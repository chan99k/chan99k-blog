import { replay, type PostState } from "../../domain/post/PostLifecycle";
import type { PostEventLog, PostStore } from "../ports";

export interface PostListItem {
  slug: string;
  category: string;
  title: string;
  /** frontmatter에 적힌 값(published|draft) */
  status: "draft" | "published";
  /** 이벤트 로그를 접어 구한 실제 단계. 이벤트가 없는 포스트는 draft로 본다(이관 글 등) */
  state: PostState;
  updatedAt: string;
}

/** 어드민 목록 화면. 본문은 싣지 않는다 - 목록은 메타만 본다 */
export async function listPosts(deps: {
  posts: PostStore;
  postEvents: PostEventLog;
}): Promise<PostListItem[]> {
  const records = await deps.posts.list();
  const items: PostListItem[] = [];
  for (const record of records) {
    const events = await deps.postEvents.read(record.slug);
    const state = events.length > 0 ? replay(events).state : "draft";
    items.push({
      slug: record.slug,
      category: record.category,
      title: record.frontmatter.title,
      status: record.frontmatter.status,
      state,
      updatedAt: record.frontmatter.updatedAt ?? record.frontmatter.publishedAt,
    });
  }
  return items;
}
