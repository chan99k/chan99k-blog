import {
  adoptableStatus,
  decide,
  eventsBrokenNotice,
  PostReplayError,
  frontmatterStatus,
  resolveState,
  stateMismatchNotice,
  type PostEvent,
  type PostState,
} from "../../domain/post/PostLifecycle";
import { AppError } from "../../errors";
import type { PostEventLog, PostFrontmatter, PostRecord, PostStore } from "../ports";

/**
 * velite.config.ts posts 컬렉션의 CATEGORIES와 수동 동기화한다(SSOT는 그쪽).
 * src/lib/content.ts도 같은 목록을 따로 들고 있다 - 세 곳이 각자 복사본이다.
 * 어드민은 워커 바운더리 안에서 블로그(src/lib)를 import할 수 없어(ADR-035, ESLint
 * no-restricted-imports) 복사가 유일한 선택이다.
 */
const CATEGORIES = [
  "infra",
  "backend",
  "frontend",
  "cs",
  "security",
  "retro",
] as const;

const SLUG = /^[a-z0-9-]+$/;

/**
 * slug 는 파일 경로의 일부가 된다(local 어댑터가 content/posts/<category>/<slug>.md 를 연다).
 * 읽기, 전이, 저장 모두 저장소를 열기 전에 이 검사를 거친다 - "../" 같은 경로 이탈을 막는 자리다.
 */
export function requirePostSlug(slug: string): void {
  if (!SLUG.test(slug)) {
    throw new AppError("VALIDATION_ERROR", 400, "slug는 소문자, 숫자, 하이픈만 허용합니다");
  }
}

/**
 * 쓰기(저장, 전이) 전에 부른다. 이벤트 로그와 frontmatter 의 status 가 어긋나면 아무것도 쓰기 전에
 * 409 로 멈춘다(C9K-366, 소유자 결정 2026-12-04: frontmatter 우선, 어긋나면 409). 그대로 진행하면
 * 저장 한 번이 로그 쪽 상태로 파일을 다시 써서, 손으로 내린 status 가 조용히 되살아난다.
 * 로그가 깨졌으면(PostReplayError) 마찬가지로 쓰기 전에 409 POST_EVENTS_BROKEN 이다. 어긋남과 코드를 나눈 이유는
 * 복구 길이 다르기 때문이다(status 를 맞추면 풀리는 쪽과, 로그 파일을 고치거나 지워야 하는 쪽).
 */
/**
 * 로그를 다시 접을 수 없는 오류인가. 규칙 밖 순서(PostReplayError)뿐 아니라, 읽는 단계에서 잘린 줄이
 * JSON 으로 풀리지 않는 경우(SyntaxError)도 깨진 로그다. 디스크 오류 같은 나머지는 깨진 로그가 아니므로 그대로 올린다.
 */
export function isBrokenLogError(e: unknown): boolean {
  return e instanceof PostReplayError || e instanceof SyntaxError;
}

/** 쓰기 전에 로그를 읽는 자리. 읽다가 깨진 줄을 만나도 쓰기 전에 409 POST_EVENTS_BROKEN 으로 멈춘다 */
export async function readEventsForWrite(postEvents: PostEventLog, slug: string): Promise<PostEvent[]> {
  try {
    return await postEvents.read(slug);
  } catch (e) {
    if (isBrokenLogError(e)) throw new AppError("POST_EVENTS_BROKEN", 409, eventsBrokenNotice(slug));
    throw e;
  }
}

export function requireConsistentState(
  slug: string,
  events: readonly PostEvent[],
  status: PostRecord["frontmatter"]["status"] | undefined,
): PostState {
  let resolved;
  try {
    resolved = resolveState(events, status);
  } catch (e) {
    if (isBrokenLogError(e)) throw new AppError("POST_EVENTS_BROKEN", 409, eventsBrokenNotice(slug));
    throw e;
  }
  if (resolved.mismatch) {
    throw new AppError("POST_STATE_MISMATCH", 409, stateMismatchNotice(slug, status));
  }
  return resolved.state;
}

/**
 * 이벤트 로그가 비어 있는 기존 글(frontmatter 만 있는 이관 글)을 로그에 들인다(C9K-366).
 * frontmatter 의 status 를 기점으로 하는 created(adoptedFrom) 하나를 남기고, 이후 로그를 돌려준다.
 * 로그가 이미 있으면 아무것도 쓰지 않는다. 새 글(저장소에 record 가 없는 글)에는 쓰지 않는다 -
 * 그쪽은 savePostDraft 가 adoptedFrom 없는 created 로 시작한다.
 */
export async function adoptLegacyPost(
  postEvents: PostEventLog,
  record: PostRecord,
  events: PostEvent[],
  at: string,
): Promise<PostEvent[]> {
  if (events.length > 0) return events;
  const decision = decide(null, { type: "create", at, adoptedFrom: adoptableStatus(record.frontmatter.status) });
  if (!decision.ok) throw new AppError("POST_TRANSITION_INVALID", 409, decision.error);
  for (const event of decision.events) await postEvents.append(record.slug, event);
  return decision.events;
}

export interface SavePostDraftInput {
  slug: string;
  category: string;
  title: string;
  summary: string;
  tags: string[];
  body: string;
  publishedAt?: string;
  coverImage?: string;
  project?: string;
  source?: string;
  featured?: boolean;
  now: Date;
}

/** 수정 가능한 필드만 비교한다. slug, status, updatedAt은 이 함수가 결정하지 않는다 */
const EDITABLE_KEYS = [
  "title",
  "summary",
  "tags",
  "category",
  "publishedAt",
  "coverImage",
  "project",
  "source",
  "featured",
  "body",
] as const;

function validate(input: SavePostDraftInput): void {
  requirePostSlug(input.slug);
  if (input.title.length < 1 || input.title.length > 100) {
    throw new AppError("VALIDATION_ERROR", 400, "title은 1~100자여야 합니다");
  }
  if (input.summary.length < 1 || input.summary.length > 300) {
    throw new AppError("VALIDATION_ERROR", 400, "summary는 1~300자여야 합니다");
  }
  if (!(CATEGORIES as readonly string[]).includes(input.category)) {
    throw new AppError("VALIDATION_ERROR", 400, `category는 다음 중 하나여야 합니다: ${CATEGORIES.join(", ")}`);
  }
  if (input.tags.length < 1 || input.tags.length > 10) {
    throw new AppError("VALIDATION_ERROR", 400, "tags는 1~10개여야 합니다");
  }
}

/** 두 frontmatter(+body)를 견주어 바뀐 키 이름만 돌려준다. 값 자체는 이벤트에 싣지 않는다 */
function changedFields(
  before: { frontmatter: PostFrontmatter; body: string },
  after: { frontmatter: PostFrontmatter; body: string },
): string[] {
  return EDITABLE_KEYS.filter((key) => {
    if (key === "body") return before.body !== after.body;
    // featured 는 키가 없으면 false 와 같다. 이관 글처럼 키가 없던 글을 다시 저장해도 잡음 이벤트가 쌓이지 않게 한다
    if (key === "featured") return Boolean(before.frontmatter.featured) !== Boolean(after.frontmatter.featured);
    return JSON.stringify(before.frontmatter[key]) !== JSON.stringify(after.frontmatter[key]);
  });
}

/**
 * 포스트를 만들거나 고친다(owner 전용). 둘을 가르는 기준은 저장소의 record 존재 여부다 -
 * record 가 없으면 created부터 시작하는 새 포스트, 있으면 edited를 덧붙이는 기존 포스트다.
 * record 는 있는데 로그가 비어 있는 글(이관 글)은 frontmatter 의 status 를 기점으로 로그에 들인 뒤
 * 기존 포스트로 다룬다 - published 글을 저장만 해도 draft 로 내려가던 문제(C9K-366)를 막는 자리다.
 * lifecycle 상태는 바꾸지 않는다(submit, publish 등은 TransitionPost의 일이다) - 다만
 * frontmatter.status는 현재 상태를 다시 계산해 항상 최신으로 맞춘다.
 */
export async function savePostDraft(
  deps: { posts: PostStore; postEvents: PostEventLog },
  input: SavePostDraftInput,
): Promise<PostRecord> {
  validate(input);

  const existingEvents = await readEventsForWrite(deps.postEvents, input.slug);
  const existingRecord = await deps.posts.find(input.slug);
  const at = input.now.toISOString();

  const frontmatter: PostFrontmatter = {
    ...(existingRecord?.frontmatter ?? {}),
    title: input.title,
    summary: input.summary,
    publishedAt: input.publishedAt ?? existingRecord?.frontmatter.publishedAt ?? at,
    category: input.category,
    tags: input.tags,
    status: "draft",
    coverImage: input.coverImage,
    project: input.project,
    source: input.source ?? existingRecord?.frontmatter.source,
    featured: input.featured ?? existingRecord?.frontmatter.featured ?? false,
    updatedAt: at,
  };

  if (!existingRecord) {
    if (existingEvents.length > 0) {
      // 파일 없이 로그만 남은 slug. 새 글로 created 를 또 쓰면 replay 가 깨지므로 거절한다
      throw new AppError("POST_TRANSITION_INVALID", 409, "포스트 파일 없이 이벤트 로그만 남아 있습니다");
    }
    const decision = decide(null, { type: "create", at });
    if (!decision.ok) throw new AppError("POST_TRANSITION_INVALID", 409, decision.error);
    for (const event of decision.events) await deps.postEvents.append(input.slug, event);
    frontmatter.status = frontmatterStatus("draft");
  } else {
    const current = requireConsistentState(input.slug, existingEvents, existingRecord.frontmatter.status);
    await adoptLegacyPost(deps.postEvents, existingRecord, existingEvents, at);
    const fields = changedFields(
      { frontmatter: existingRecord.frontmatter, body: existingRecord.body },
      { frontmatter, body: input.body },
    );
    if (fields.length > 0) {
      const decision = decide(current, { type: "edit", at, fields });
      if (!decision.ok) throw new AppError("POST_TRANSITION_INVALID", 409, decision.error);
      for (const event of decision.events) await deps.postEvents.append(input.slug, event);
    }
    frontmatter.status = frontmatterStatus(current);
  }

  const record: PostRecord = { slug: input.slug, category: input.category, frontmatter, body: input.body };
  await deps.posts.save(record);
  return record;
}
