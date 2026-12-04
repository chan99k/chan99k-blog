/**
 * 저작 어드민(로컬 전용)이 쓰는 포스트 상태 기계.
 *
 * velite의 `status`는 published|draft 둘뿐이지만, 글을 쓰는 동안의 실제 진행은
 * draft -> review -> published -> archived 네 단계다. 이 간극을 좁히려고
 * "지금 몇 단계인지"를 frontmatter가 아니라 **이벤트 로그**로 따로 들고 간다.
 *
 * 이벤트는 append-only다 - 이미 적힌 이벤트를 고치거나 지우는 함수를 이 파일에
 * 두지 않는다. "무엇을 했는지"의 역사를 지우면, 나중에 "왜 이 글이 지금 이
 * 상태인지"를 설명할 길이 사라진다. 상태는 항상 이벤트를 처음부터 다시 접어서
 * (replay) 구한다 - 상태 필드를 따로 저장해 두 값이 어긋나는 사고를 구조적으로
 * 없앤다.
 */

export const POST_STATES = ["draft", "review", "published", "archived"] as const;
export type PostState = (typeof POST_STATES)[number];

export const POST_EVENTS = [
  "created",
  "edited",
  "submitted",
  "returned",
  "published",
  "unpublished",
  "archived",
  "restored",
] as const;
export type PostEventType = (typeof POST_EVENTS)[number];

interface PostEventBase {
  at: string; // ISO 8601
  /** 지금은 owner 하나뿐이다(로컬 어드민은 owner 전용). 그래도 "누가"를 이벤트에 못박아 둔다 */
  actor: "owner";
}

/**
 * 이벤트 로그 없이 frontmatter 만 있던 글(이관 글 등)을 로그에 처음 들일 때의 기점 상태.
 * frontmatter 의 status 는 draft|published 둘뿐이라 이 둘만 받는다.
 * created 에 이 값이 있으면 "새로 쓴 글"이 아니라 "이미 이 상태로 있던 글을 기록하기 시작했다"는 뜻이고,
 * replay 는 draft 대신 이 상태에서 접기 시작한다. 없으면 draft(새 글)다.
 */
export type AdoptableStatus = "draft" | "published";

/** edited만 본문을 싣지 않는다 - 리뷰어 입력을 영구 로그에 남기지 않는다는 ADR-038 취지를 여기도 따른다 */
export type PostEvent =
  | (PostEventBase & { type: "created"; adoptedFrom?: AdoptableStatus })
  | (PostEventBase & { type: "edited"; fields: string[] })
  | (PostEventBase & { type: "submitted" })
  | (PostEventBase & { type: "returned" })
  | (PostEventBase & { type: "published" })
  | (PostEventBase & { type: "unpublished" })
  | (PostEventBase & { type: "archived" })
  | (PostEventBase & { type: "restored" });

/**
 * 상태 x 이벤트 -> 다음 상태. 허용되지 않는 칸은 키 자체를 비워 둔다(undefined).
 *
 *            created   edited   submitted   returned   published   unpublished   archived   restored
 *   draft       -       draft     review        -           -            -        archived      -
 *   review      -       review      -         draft       published      -        archived      -
 *   published   -      published    -            -           -          draft      archived      -
 *   archived    -         -         -            -           -            -           -        draft
 *
 * "created"는 표에 없다 - 상태가 아직 없을 때(replay가 빈 상태에서 접기 시작할 때)만
 * 유효한 특수 이벤트라서, 기존 상태를 입력으로 받는 이 표에는 둘 자리가 없다.
 */
const TRANSITIONS: Record<PostState, Partial<Record<PostEventType, PostState>>> = {
  draft: { edited: "draft", submitted: "review", archived: "archived" },
  review: { edited: "review", returned: "draft", published: "published", archived: "archived" },
  published: { edited: "published", unpublished: "draft", archived: "archived" },
  archived: { restored: "draft" },
};

/** 허용되면 다음 상태, 아니면 null. 표를 직접 들여다보지 않도록 창구를 하나로 둔다 */
export function nextState(state: PostState, event: PostEventType): PostState | null {
  return TRANSITIONS[state][event] ?? null;
}

/** replay가 불가능한 이벤트 열을 만났을 때 던진다. 도메인 전용 타입 - AppError를 모른다(ADR-035) */
export class PostReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostReplayError";
  }
}

export interface PostSnapshot {
  state: PostState;
  /** 이벤트 개수. 낙관적 동시수정 검사에 쓸 수 있도록 남겨 둔다(지금은 소비하지 않음) */
  version: number;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

/**
 * 이벤트 목록을 처음부터 접어 지금 상태를 구한다. 빈 목록이거나 이벤트 순서가
 * 상태 기계와 맞지 않으면 PostReplayError를 던진다 - 저장소가 깨진 데이터를
 * 들고 있다는 뜻이라 조용히 넘기지 않는다.
 */
export function replay(events: readonly PostEvent[]): PostSnapshot {
  if (events.length === 0) {
    throw new PostReplayError("이벤트가 없는 포스트는 재구성할 수 없습니다");
  }

  const [first, ...rest] = events;
  if (first.type !== "created") {
    throw new PostReplayError("첫 이벤트는 created여야 합니다");
  }

  if (first.adoptedFrom !== undefined && first.adoptedFrom !== "draft" && first.adoptedFrom !== "published") {
    throw new PostReplayError("created의 adoptedFrom은 draft 또는 published여야 합니다");
  }
  let state: PostState = first.adoptedFrom ?? "draft";
  let updatedAt = first.at;
  let publishedAt: string | undefined;

  for (const event of rest) {
    if (event.type === "created") {
      throw new PostReplayError("created는 한 번만 허용됩니다");
    }
    const next = nextState(state, event.type);
    if (next === null) {
      throw new PostReplayError(`${state} 상태에서 ${event.type}는 허용되지 않습니다`);
    }
    state = next;
    updatedAt = event.at;
    if (event.type === "published") publishedAt = event.at;
  }

  return { state, version: events.length, createdAt: first.at, updatedAt, publishedAt };
}

/** edit 명령에 실릴 필드 - 본문을 싣지 않으므로 "무엇이 바뀌었는지"만 전달한다 */
export type PostCommand =
  | { type: "create"; at: string; adoptedFrom?: AdoptableStatus }
  | { type: "edit"; at: string; fields: string[] }
  | { type: "submit"; at: string }
  | { type: "return"; at: string }
  | { type: "publish"; at: string }
  | { type: "unpublish"; at: string }
  | { type: "archive"; at: string }
  | { type: "restore"; at: string };

export type DecideResult =
  | { ok: true; events: PostEvent[] }
  | { ok: false; error: string };

const EVENT_OF: Record<PostCommand["type"], PostEventType> = {
  create: "created",
  edit: "edited",
  submit: "submitted",
  return: "returned",
  publish: "published",
  unpublish: "unpublished",
  archive: "archived",
  restore: "restored",
};

/**
 * 명령을 이벤트로 바꾼다. 아무것도 바꾸지 않는다(mutate하지 않는다) - 호출부가 받은
 * 이벤트를 로그에 append할지 말지는 이 함수의 책임이 아니다.
 * `current`는 replay() 결과의 state이거나, 아직 생성되지 않았으면 null이다.
 */
export function decide(current: PostState | null, command: PostCommand): DecideResult {
  if (command.type === "create") {
    if (current !== null) {
      return { ok: false, error: "이미 생성된 포스트입니다" };
    }
    const created: PostEvent = command.adoptedFrom
      ? { type: "created", at: command.at, actor: "owner", adoptedFrom: command.adoptedFrom }
      : { type: "created", at: command.at, actor: "owner" };
    return { ok: true, events: [created] };
  }

  if (current === null) {
    return { ok: false, error: "생성되지 않은 포스트에는 사용할 수 없습니다" };
  }

  const eventType = EVENT_OF[command.type];
  if (nextState(current, eventType) === null) {
    return { ok: false, error: `${current} 상태에서 ${command.type}는 허용되지 않습니다` };
  }

  if (command.type === "edit") {
    return {
      ok: true,
      events: [{ type: "edited", at: command.at, actor: "owner", fields: command.fields }],
    };
  }
  // command.type이 "edit"이 아님을 위에서 걸러냈으므로 eventType도 "edited"가 아니다.
  // 나머지 여섯 이벤트는 모두 { type, at, actor }만 싣는 같은 모양이라 단언으로 충분하다.
  return { ok: true, events: [{ type: eventType, at: command.at, actor: "owner" } as PostEvent] };
}

/**
 * velite frontmatter의 `status`는 published|draft 둘뿐이다(스키마 SSOT: velite.config.ts).
 * review, archived는 velite가 모르는 상태이므로, published가 아닌 모든 상태를
 * draft로 내려 적는다 - 네 상태를 두 상태로 뭉개는 손실 매핑이며, 실제 단계는
 * 이벤트 로그(PostEventLog)가 SSOT로 남아 있어 언제든 다시 구할 수 있다.
 */
export function frontmatterStatus(state: PostState): "draft" | "published" {
  return state === "published" ? "published" : "draft";
}

export interface ResolvedState {
  /** 화면과 전이 판단에 쓰는 단계 */
  state: PostState;
  /**
   * 이벤트 로그가 말하는 status 와 frontmatter 의 status 가 다르다. 손으로 status 를 고쳤거나,
   * 이벤트는 썼는데 파일 저장이 실패한 경우다. 이때 state 는 frontmatter 를 따른다
   */
  mismatch: boolean;
}

/**
 * 글의 현재 단계를 구하는 유일한 규칙. 목록, 상세, 전이, 저장이 모두 이 함수로 읽는다(C9K-366).
 *
 * 상태의 정본은 frontmatter 의 status 다(ADR-044 결정 1). 이벤트 로그는 기록이고, frontmatter 로
 * 표현할 수 없는 세부 단계(review, archived)를 알려 줄 때만 쓴다. 그래서:
 * - 로그가 없으면(이관 글 등) frontmatter status 가 곧 단계다. 첫 저장이나 첫 전이 때
 *   adoptedFrom 을 실은 created 로 로그에 들어온다
 * - 로그가 있고 frontmatterStatus(replay 결과)가 frontmatter 와 같으면 replay 의 세부 단계를 쓴다
 *   (파일 draft + 로그 review 는 어긋남이 아니다)
 * - 다르면 frontmatter 를 따르고 mismatch 를 세운다. 읽기는 이 표시로 경고하고, 쓰기는 거절한다
 * 로그가 깨졌으면 replay 가 던진 PostReplayError 를 그대로 올린다.
 */
export function resolveState(
  events: readonly PostEvent[],
  frontmatter: AdoptableStatus | undefined,
): ResolvedState {
  const fileStatus = adoptableStatus(frontmatter);
  if (events.length === 0) return { state: fileStatus, mismatch: false };
  const logged = replay(events).state;
  if (frontmatterStatus(logged) !== fileStatus) return { state: fileStatus, mismatch: true };
  return { state: logged, mismatch: false };
}

/**
 * 어긋남 안내 문구. 서버의 409(POST_STATE_MISMATCH)와 편집기의 읽기 시 안내가 같은 문구를 쓰도록 여기 하나만 둔다.
 * 어긋났다면 기록상 status 는 파일의 반대쪽이다(draft|published 두 값뿐). 복구 길은 둘이다:
 * frontmatter 를 기록에 맞추거나(이력 유지), 로그 파일을 지워 지금 frontmatter 로 다시 시작한다(이력을 잃는다).
 */
export function stateMismatchNotice(slug: string, frontmatter: AdoptableStatus | undefined): string {
  const fileStatus = adoptableStatus(frontmatter);
  const logged: AdoptableStatus = fileStatus === "draft" ? "published" : "draft";
  return (
    `이벤트 기록(${logged})과 frontmatter 의 status(${fileStatus})가 다릅니다. 상태의 정본은 frontmatter 입니다. ` +
    `frontmatter 의 status 를 ${logged} 로 기록에 맞추거나, content/.events/${slug}.jsonl 을 지우면 ` +
    `현재 frontmatter 상태로 다시 기록을 시작합니다(지우면 그 글의 이력을 잃습니다).`
  );
}

/**
 * 로그가 깨져 다시 접을 수 없을 때의 안내 문구(C9K-366 후속). 서버의 409(POST_EVENTS_BROKEN)와 편집기의
 * 읽기 시 안내가 같은 문구를 쓴다. 어긋남과 달리 status 를 맞춰도 풀리지 않는다 - 로그 자체를 고쳐야 한다.
 * 복구 길은 둘이다: 로그 파일을 열어 잘린 줄이나 순서가 틀린 줄을 고치거나(이력 유지),
 * 로그 파일을 지워 지금 frontmatter 로 다시 시작한다(이력을 잃는다). 어긋남 안내와 톤을 맞춘다.
 */
export function eventsBrokenNotice(slug: string): string {
  return (
    `이벤트 기록을 읽을 수 없습니다(잘린 줄이거나 순서가 상태 규칙과 맞지 않습니다). 상태의 정본은 frontmatter 입니다. ` +
    `content/.events/${slug}.jsonl 의 깨진 줄을 고치거나, 그 파일을 지우면 ` +
    `현재 frontmatter 상태로 다시 기록을 시작합니다(지우면 그 글의 이력을 잃습니다).`
  );
}

/**
 * 파일에서 읽은 frontmatter.status 를 기점 상태로 좁힌다. velite 는 status 가 없으면 draft 로 보므로
 * (velite.config.ts posts 컬렉션 `default('draft')`) published 가 아닌 값은 모두 draft 다.
 */
export function adoptableStatus(status: AdoptableStatus | undefined): AdoptableStatus {
  return status === "published" ? "published" : "draft";
}
