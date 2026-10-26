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
  /** 이벤트 로그를 다시 접을 수 없을 때만 true. 이때 state 는 frontmatter.status 로 대신한다 */
  eventsBroken?: true;
}

/** 어드민 목록 화면. 본문은 싣지 않는다 - 목록은 메타만 본다 */
export async function listPosts(deps: {
  posts: PostStore;
  postEvents: PostEventLog;
}): Promise<PostListItem[]> {
  const records = await deps.posts.list();
  const items: PostListItem[] = [];
  for (const record of records) {
    // 깨진 로그(잘린 줄, 규칙 밖 순서) 하나가 목록 전체를 실패시키지 않게 글 단위로 가둔다
    let state: PostState = record.frontmatter.status === "published" ? "published" : "draft";
    let eventsBroken: true | undefined;
    try {
      const events = await deps.postEvents.read(record.slug);
      if (events.length > 0) state = replay(events).state;
    } catch {
      eventsBroken = true;
    }
    items.push({
      slug: record.slug,
      category: record.category,
      title: record.frontmatter.title,
      status: record.frontmatter.status,
      state,
      updatedAt: record.frontmatter.updatedAt ?? record.frontmatter.publishedAt,
      ...(eventsBroken ? { eventsBroken } : {}),
    });
  }
  return items;
}
