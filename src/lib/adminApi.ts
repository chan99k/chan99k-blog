/**
 * 저작 어드민(로컬 전용) API 클라이언트.
 *
 * 서버 쪽 라우트: workers/interview/src/interfaces/http/routes/posts.ts
 * (`/api/admin/posts*`, owner 전용). 이 경로는 로컬 연습 서버
 * (workers/interview/local/server.ts, http://127.0.0.1:8788)에만 존재한다 -
 * 워커 컨테이너(containerFor)는 posts/postEvents를 채우지 않으므로 프로덕션에서는
 * 항상 404다. 이 UI를 `:3000`(Next dev)에 직접 열면 같은 이유로 이 경로가 없어
 * JSON이 아닌 Next의 404 HTML이 돌아온다 - throwFromResponse가 그 모양을
 * NOT_LOCAL_SERVER로 구분해 안내 문구를 낸다.
 */

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function throwFromResponse(res: Response): Promise<never> {
  let code = "INTERNAL_ERROR";
  let message = `요청 실패 (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (body.error) code = body.error;
    if (body.message) message = body.message;
  } catch {
    // JSON이 아니다 - 이 오리진이 /api/admin을 모른다는 뜻(:3000에 직접 떠 있을 때의 모양).
    if (res.status === 404) {
      throw new ApiError(
        "NOT_LOCAL_SERVER",
        404,
        "npm run demo 로 띄운 127.0.0.1:8788 에서 열어 주세요.",
      );
    }
  }
  throw new ApiError(code, res.status, message);
}

export type PostFrontmatterStatus = "draft" | "published";

/** 저작 어드민이 보는 실제 생애주기 단계. velite status(draft|published)보다 세밀하다 */
export type PostState = "draft" | "review" | "published" | "archived";

export interface PostFrontmatter {
  title: string;
  summary: string;
  publishedAt: string;
  category: string;
  tags: string[];
  status: PostFrontmatterStatus;
  updatedAt?: string;
  featured?: boolean;
  coverImage?: string;
  project?: string;
  source?: string;
}

export interface PostRecord {
  slug: string;
  category: string;
  frontmatter: PostFrontmatter;
  body: string;
}

export interface PostListItem {
  slug: string;
  category: string;
  title: string;
  status: PostFrontmatterStatus;
  state: PostState;
  updatedAt: string;
  /** 이벤트 기록과 frontmatter status 가 어긋날 때만 true. state 는 frontmatter 를 따른다 */
  stateMismatch?: true;
  /** 이벤트 기록을 다시 접을 수 없을 때만 true. state 는 frontmatter.status 로 대신한다 */
  eventsBroken?: true;
}

export type PostEventType =
  | "created"
  | "edited"
  | "submitted"
  | "returned"
  | "published"
  | "unpublished"
  | "archived"
  | "restored";

export interface PostEvent {
  type: PostEventType;
  at: string;
  actor: "owner";
  /** edited 이벤트에만 있다 - 바뀐 필드 이름만, 값은 싣지 않는다 */
  fields?: string[];
  /** created 에만 있을 수 있다. 로그 없이 있던 글을 이 상태로 처음 기록했다는 뜻(C9K-366) */
  adoptedFrom?: PostFrontmatterStatus;
}

export interface ReadPostResult {
  record: PostRecord;
  state: PostState;
  events: PostEvent[];
  /** 이벤트 기록과 frontmatter status 가 어긋날 때만 true. 이 글의 저장과 전이는 409(POST_STATE_MISMATCH)다 */
  stateMismatch?: true;
  /** 이벤트 기록을 다시 접을 수 없을 때만 true. 이 글의 저장과 전이는 409(POST_EVENTS_BROKEN)다. state 는 frontmatter 를 따른다 */
  eventsBroken?: true;
}

/** create, edit은 저장(saveDraft)의 일이다. 전이는 나머지 여섯 명령뿐이다 */
export type TransitionCommand =
  | "submit"
  | "return"
  | "publish"
  | "unpublish"
  | "archive"
  | "restore";

export interface TransitionResult {
  state: PostState;
  event: PostEvent;
}

export interface SaveDraftInput {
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
}

export async function listPosts(): Promise<PostListItem[]> {
  const res = await fetch("/api/admin/posts", { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  const body = (await res.json()) as { posts: PostListItem[] };
  return body.posts;
}

export async function readPost(slug: string): Promise<ReadPostResult> {
  const res = await fetch(`/api/admin/posts/${encodeURIComponent(slug)}`, {
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 신규/기존 포스트 저장. 이벤트 로그가 비어 있던 포스트는 서버가 created부터 만든다 */
export async function saveDraft(slug: string, input: SaveDraftInput): Promise<PostRecord> {
  const res = await fetch(`/api/admin/posts/${encodeURIComponent(slug)}`, {
    method: "PUT",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) return throwFromResponse(res);
  const body = (await res.json()) as { record: PostRecord };
  return body.record;
}

export async function transitionPost(
  slug: string,
  event: TransitionCommand,
): Promise<TransitionResult> {
  const res = await fetch(`/api/admin/posts/${encodeURIComponent(slug)}/transitions`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ event }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 인증이 없거나(owner 쿠키 없음) owner가 아닌 경우 - /admin 안내로 다뤄야 한다 */
export function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.code === "INVALID_KEY" || error.code === "ACCESS_FORBIDDEN")
  );
}

/** 127.0.0.1:8788이 아닌 오리진(:3000 직접 접속 등)에서 호출된 경우 */
export function isNotLocalServer(error: unknown): boolean {
  return error instanceof ApiError && error.code === "NOT_LOCAL_SERVER";
}

/** 이벤트 기록과 frontmatter status 가 어긋나 저장, 전이가 거절된 경우(C9K-366) */
export function isStateMismatch(error: unknown): boolean {
  return error instanceof ApiError && error.code === "POST_STATE_MISMATCH";
}

/** 이벤트 기록이 깨져 저장, 전이가 거절된 경우(C9K-366 후속) */
export function isEventsBroken(error: unknown): boolean {
  return error instanceof ApiError && error.code === "POST_EVENTS_BROKEN";
}

/** 포스트를 찾지 못한 경우 */
export function isPostNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === "POST_NOT_FOUND";
}
