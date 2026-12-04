import { adoptableStatus, resolveState, type PostEvent, type PostState } from "../../domain/post/PostLifecycle";
import { AppError } from "../../errors";
import type { PostEventLog, PostRecord, PostStore } from "../ports";
import { isBrokenLogError, requirePostSlug } from "./SavePostDraft";

export interface ReadPostResult {
  record: PostRecord;
  state: PostState;
  events: PostEvent[];
  /** 이벤트 로그와 frontmatter status 가 어긋날 때만 true. state 는 frontmatter 를 따른다. 저장과 전이는 409 가 된다 */
  stateMismatch?: true;
  /** 이벤트 로그를 다시 접을 수 없을 때만 true(ListPosts 와 같은 이름). state 는 frontmatter 를 따르고 events 는 읽은 그대로(읽기 자체가 실패했으면 빈 배열)다. 저장과 전이는 409 POST_EVENTS_BROKEN 이 된다 */
  eventsBroken?: true;
}

/** 어드민 상세/편집 화면. 글 하나의 frontmatter, 본문, 실제 단계, 이벤트 이력을 함께 돌려준다 */
export async function readPost(
  deps: { posts: PostStore; postEvents: PostEventLog },
  input: { slug: string },
): Promise<ReadPostResult> {
  requirePostSlug(input.slug);
  const record = await deps.posts.find(input.slug);
  if (!record) throw new AppError("POST_NOT_FOUND", 404, "포스트를 찾을 수 없습니다");

  // 로그가 깨져 있으면(잘린 줄, 규칙 밖 순서) 500 이 아니라 frontmatter 상태로 대신 돌려주고 표시를 붙인다.
  // 읽기가 열려 있어야 편집기에서 복구 길을 안내할 수 있다. 저장과 전이는 쓰기 전에 409 POST_EVENTS_BROKEN 이다
  const broken = { record, state: adoptableStatus(record.frontmatter.status), events: [] as PostEvent[], eventsBroken: true as const };
  let events: PostEvent[];
  try {
    events = await deps.postEvents.read(input.slug);
  } catch (e) {
    if (!isBrokenLogError(e)) throw e;
    return broken;
  }
  // 목록(ListPosts)과 같은 규칙으로 읽는다. 로그가 없는 글은 frontmatter.status 가 현재 단계다
  try {
    const { state, mismatch } = resolveState(events, record.frontmatter.status);
    return { record, state, events, ...(mismatch ? { stateMismatch: true as const } : {}) };
  } catch (e) {
    if (!isBrokenLogError(e)) throw e;
    return { ...broken, events };
  }
}
