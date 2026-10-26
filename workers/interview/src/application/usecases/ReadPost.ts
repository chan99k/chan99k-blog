import { replay, type PostEvent, type PostState } from "../../domain/post/PostLifecycle";
import { AppError } from "../../errors";
import type { PostEventLog, PostRecord, PostStore } from "../ports";
import { requirePostSlug } from "./SavePostDraft";

export interface ReadPostResult {
  record: PostRecord;
  state: PostState;
  events: PostEvent[];
}

/** 어드민 상세/편집 화면. 글 하나의 frontmatter, 본문, 실제 단계, 이벤트 이력을 함께 돌려준다 */
export async function readPost(
  deps: { posts: PostStore; postEvents: PostEventLog },
  input: { slug: string },
): Promise<ReadPostResult> {
  requirePostSlug(input.slug);
  const record = await deps.posts.find(input.slug);
  if (!record) throw new AppError("POST_NOT_FOUND", 404, "포스트를 찾을 수 없습니다");

  const events = await deps.postEvents.read(input.slug);
  const state = events.length > 0 ? replay(events).state : "draft";
  return { record, state, events };
}
