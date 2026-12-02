import { appendEvent, replay, type SessionEvent, type SessionSnapshot } from "./SessionLifecycle";

export interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface Session {
  sessionId: string;
  key: string;
  phase: number;
  turnCount: number;
  messages: Message[];
  startedAt: string;
  /**
   * 시작할 때 서버가 확정한 질문의 id. 세션 기록(SessionRecord)이 주제를 셀 때 쓴다.
   * 옵셔널인 이유는 `events` 와 같다. 이 필드 전에 저장된 세션과 질문 없이 시작한
   * 세션(오늘의 질문)에는 없다.
   */
  questionId?: string;
  /**
   * 생애주기 이벤트 로그(append-only). 옵셔널인 이유는 KV 호환 규칙이다 - 이
   * 필드를 도입하기 전에 저장된 세션은 `events`가 아예 없다. 그런 세션은
   * replaySession()이 open 상태 + 기존 turnCount로 재구성한다(아래 참고).
   */
  events?: SessionEvent[];
}

/**
 * 첫 질문(seed)은 assistant 메시지로 이력에 깔린다 — 화면에서 면접관이 먼저
 * 물은 것으로 보이고, 모델도 자기가 무엇을 물었는지 알게 된다. seed 없이
 * 사용자 답변만 보내면 면접관은 무엇에 대한 답인지 알 수 없다.
 */
export function newSession(
  sessionId: string,
  key: string,
  startedAt: string,
  seedQuestion?: string,
  questionId?: string,
): Session {
  return {
    sessionId,
    key,
    phase: 1,
    turnCount: 0,
    messages: seedQuestion ? [{ role: "assistant", content: seedQuestion }] : [],
    startedAt,
    // 질문 문장과 id 는 한 쌍이다. 문장 없이 id 만 남기지 않는다
    ...(seedQuestion && questionId ? { questionId } : {}),
    events: [{ type: "started", at: startedAt }],
  };
}

/** 다른 키로 만든 세션에 올라타지 못하게 한다. */
export function isOwnedBy(session: Session, key: string): boolean {
  return session.key === key;
}

/**
 * `at`은 호출부가 넘긴다(AnswerTurn의 `input.now`) - 도메인 함수가 직접
 * `Date.now()`를 읽지 않는다. PostLifecycle의 커맨드가 `at`을 명시적으로
 * 받는 것과 같은 이유다: 시각을 함수 밖에서 정해야 테스트가 결정적이다.
 */
export function withUserMessage(session: Session, content: string, at: string): Session {
  return {
    ...session,
    messages: [...session.messages, { role: "user", content }],
    events: appendEvent(session.events ?? [], { type: "answered", at }),
  };
}

/** 답변 한 턴이 끝난 상태. 턴 수는 면접관 응답이 완성된 시점에만 오른다. */
export function withAssistantMessage(session: Session, content: string, at: string): Session {
  return {
    ...session,
    messages: [...session.messages, { role: "assistant", content }],
    turnCount: session.turnCount + 1,
    events: appendEvent(session.events ?? [], { type: "replied", at }),
  };
}

/**
 * 마무리 턴을 닫는다. withAssistantMessage(replied) 다음에 부른다 - 세션은 open으로
 * 돌아온 뒤에야 ended로 갈 수 있다(SessionLifecycle 전이표). 메시지와 턴 수는
 * 건드리지 않는다. 언제 닫을지는 호출부가 정한다.
 */
export function withConclusion(session: Session, at: string): Session {
  return {
    ...session,
    events: appendEvent(session.events ?? [], { type: "concluded", at }),
  };
}

/**
 * KV 호환 규칙: `events` 필드가 없는(이 기능 도입 전에 저장된) 세션은 open
 * 상태, 기존 turnCount 그대로 재구성한다 - 없는 이력을 started 하나로
 * 지어내지 않는다. `events`가 있으면 SessionLifecycle.replay()로 접는다.
 */
export function replaySession(session: Session): SessionSnapshot {
  if (session.events === undefined || session.events.length === 0) {
    return {
      state: "open",
      turns: session.turnCount,
      startedAt: session.startedAt,
      lastAt: session.startedAt,
    };
  }
  return replay(session.events);
}

/** 닫힌 세션인지. 상태 판정을 replaySession 한곳에 둔다 */
export function isEnded(session: Session): boolean {
  return replaySession(session).state === "ended";
}
