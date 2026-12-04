/**
 * 면접 세션(Session)의 상태 기계 + append-only 이벤트 로그.
 *
 * PostLifecycle.ts와 같은 모양이다 - 상태를 별도 필드로 저장하지 않고 이벤트를
 * 처음부터 접어(replay) 구한다. 다른 이유는 같다: 저장된 상태와 실제 이력이
 * 어긋나는 사고를 구조적으로 없앤다. 이미 적힌 이벤트를 고치거나 지우는 함수는
 * 이 파일에 두지 않는다.
 *
 * 상태 4종 (각각을 둔 이유):
 * - open: 다음 답을 기다리는 중. 세션이 막 시작했거나 직전 턴이 끝난 상태
 * - replying: 사용자가 답을 보냈고 모델 응답이 아직 끝나지 않은 상태.
 *   AnswerTurn이 모델을 부르는 동안이 여기다
 * - ended: 끝난 세션. 면접이 마무리 턴으로 끝났거나(concluded),
 *   reviewer의 턴이 소진된 경우(exhausted). owner가 닫는 경로는 아직 미구현이라
 *   상태만 자리를 둔다
 * - expired: TTL(KV `SESSION_TTL_SEC`)이 지난 세션. KV는 만료 시 레코드 자체를
 *   지우므로 이 상태로의 전이는 지금 코드에서 실제로 쓰이지 않는다 - 레코드가
 *   남아 있는데 시각상 만료로 판정해야 하는 미래 경로(예: 만료 유예, 관리자 조회)를
 *   위해 상태와 이벤트 자리만 비워 둔다
 */

export const SESSION_STATES = ["open", "replying", "ended", "expired"] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export const SESSION_EVENTS = [
  "started",
  "answered",
  "replied",
  "failed",
  "exhausted",
  "expired",
  "concluded",
] as const;
export type SessionEventType = (typeof SESSION_EVENTS)[number];

interface SessionEventBase {
  at: string; // ISO 8601
}

export type SessionEvent =
  | (SessionEventBase & { type: "started" })
  | (SessionEventBase & { type: "answered" })
  | (SessionEventBase & { type: "replied" })
  | (SessionEventBase & { type: "failed" })
  | (SessionEventBase & { type: "exhausted" })
  | (SessionEventBase & { type: "expired" })
  | (SessionEventBase & { type: "concluded" });

/**
 * 상태 x 이벤트 -> 다음 상태. 허용되지 않는 칸은 키 자체를 비워 둔다(undefined).
 *
 *            started   answered   replied   failed   exhausted   expired     concluded
 *   open        -        replying     -        -        ended      expired     ended
 *   replying    -           -       open      open         -           -          -
 *   ended       -           -         -        -           -           -          -
 *   expired     -           -         -        -           -           -          -
 *
 * "started"는 표에 없다 - created와 같은 이유로, 상태가 아직 없을 때만 유효한
 * 특수 이벤트라서 기존 상태를 입력으로 받는 표에는 자리가 없다.
 *
 * exhausted는 오늘 코드에서 open 상태에서만 일어난다 - 턴 허용 여부는 모델을 부르기 전(=아직 open)에
 * 판정하기 때문이다(UsagePolicy.decideUsage). replying 중에
 * 소진 판정이 끼어드는 경로는 없다.
 *
 * concluded는 마무리 턴의 replied 바로 뒤, open에서 적힌다. replying에서 바로 닫지
 * 않는 이유: turns를 올리는 이벤트는 replied 하나뿐이라 마무리 턴도 replied로
 * 한 턴을 센 다음에 닫아야 turns 불변식이 유지된다.
 */
const TRANSITIONS: Record<SessionState, Partial<Record<SessionEventType, SessionState>>> = {
  open: { answered: "replying", exhausted: "ended", expired: "expired", concluded: "ended" },
  replying: { replied: "open", failed: "open" },
  ended: {},
  expired: {},
};

/** 허용되면 다음 상태, 아니면 null. 표를 직접 들여다보지 않도록 창구를 하나로 둔다 */
export function nextState(state: SessionState, event: SessionEventType): SessionState | null {
  return TRANSITIONS[state][event] ?? null;
}

/** replay가 불가능한 이벤트 열을 만났을 때 던진다. 도메인 전용 타입 - AppError를 모른다(ADR-035) */
export class SessionReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionReplayError";
  }
}

export interface SessionSnapshot {
  state: SessionState;
  /** replied 이벤트 개수와 항상 같다 (불변식 - 아래 replay()가 지킨다) */
  turns: number;
  startedAt: string;
  lastAt: string;
}

/**
 * 이벤트 목록을 처음부터 접어 지금 상태를 구한다. 빈 목록이거나 이벤트 순서가
 * 상태 기계와 맞지 않으면 SessionReplayError를 던진다 - 저장소가 깨진 데이터를
 * 들고 있다는 뜻이라 조용히 넘기지 않는다.
 *
 * events가 없는(마이그레이션 전) 세션을 다루는 규칙은 여기 없다 - 그건 저장된
 * 레코드 형태에 대한 호환 규칙이라 Session.ts의 replaySession()이 담당한다.
 */
export function replay(events: readonly SessionEvent[]): SessionSnapshot {
  if (events.length === 0) {
    throw new SessionReplayError("이벤트가 없는 세션은 재구성할 수 없습니다");
  }

  const [first, ...rest] = events;
  if (first.type !== "started") {
    throw new SessionReplayError("첫 이벤트는 started여야 합니다");
  }

  let state: SessionState = "open";
  let turns = 0;
  let lastAt = first.at;

  for (const event of rest) {
    if (event.type === "started") {
      throw new SessionReplayError("started는 한 번만 허용됩니다");
    }
    const next = nextState(state, event.type);
    if (next === null) {
      throw new SessionReplayError(`${state} 상태에서 ${event.type}는 허용되지 않습니다`);
    }
    state = next;
    lastAt = event.at;
    if (event.type === "replied") turns += 1;
  }

  return { state, turns, startedAt: first.at, lastAt };
}

/** 명령. 이벤트 타입명과 다른 이름을 쓰는 이유는 PostLifecycle과 같다 - 명령은 "하려는 일",
 * 이벤트는 "일어난 일"이라 시제가 다르다 */
export type SessionCommand =
  | { type: "start"; at: string }
  | { type: "answer"; at: string }
  | { type: "reply"; at: string }
  | { type: "fail"; at: string }
  | { type: "exhaust"; at: string }
  | { type: "expire"; at: string }
  | { type: "conclude"; at: string };

export type DecideResult =
  | { ok: true; events: SessionEvent[] }
  | { ok: false; error: string };

const EVENT_OF: Record<SessionCommand["type"], SessionEventType> = {
  start: "started",
  answer: "answered",
  reply: "replied",
  fail: "failed",
  exhaust: "exhausted",
  expire: "expired",
  conclude: "concluded",
};

/**
 * 명령을 이벤트로 바꾼다. 아무것도 바꾸지 않는다(mutate하지 않는다) - 호출부가 받은
 * 이벤트를 로그에 append할지 말지는 이 함수의 책임이 아니다.
 * `current`는 replay() 결과의 state이거나, 아직 시작되지 않았으면 null이다.
 */
export function decide(current: SessionState | null, command: SessionCommand): DecideResult {
  if (command.type === "start") {
    if (current !== null) {
      return { ok: false, error: "이미 시작된 세션입니다" };
    }
    return { ok: true, events: [{ type: "started", at: command.at }] };
  }

  if (current === null) {
    return { ok: false, error: "시작되지 않은 세션에는 사용할 수 없습니다" };
  }

  const eventType = EVENT_OF[command.type];
  if (nextState(current, eventType) === null) {
    return { ok: false, error: `${current} 상태에서 ${command.type}는 허용되지 않습니다` };
  }

  return { ok: true, events: [{ type: eventType, at: command.at }] };
}

/** append-only - 이벤트를 고치거나 지우는 함수는 이 파일에 없다. 새 배열을 만들어 돌려준다 */
export function appendEvent(
  events: readonly SessionEvent[],
  event: SessionEvent,
): SessionEvent[] {
  return [...events, event];
}
