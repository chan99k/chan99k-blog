import {
  decide,
  frontmatterStatus,
  nextState,
  type PostCommand,
  type PostEvent,
  type PostState,
} from "../../domain/post/PostLifecycle";
import { AppError } from "../../errors";
import type { PostEventLog, PostStore } from "../ports";
import { adoptLegacyPost, readEventsForWrite, requireConsistentState, requirePostSlug } from "./SavePostDraft";

/** create, edit은 SavePostDraft의 일이다. 전이는 나머지 여섯 명령뿐이다 */
export type TransitionCommand = Exclude<PostCommand["type"], "create" | "edit">;

export interface TransitionPostInput {
  slug: string;
  event: TransitionCommand;
  now: Date;
}

export interface TransitionPostResult {
  state: PostState;
  event: PostEvent;
}

/**
 * 생애주기 전이(owner 전용). 이벤트를 append하고, 그 결과로 바뀐 상태를
 * frontmatter.status에 반영해 velite가 보는 값을 맞춘다(POST_LIFECYCLE 매핑은
 * domain/post/PostLifecycle.ts의 frontmatterStatus가 유일한 창구다).
 */
export async function transitionPost(
  deps: { posts: PostStore; postEvents: PostEventLog },
  input: TransitionPostInput,
): Promise<TransitionPostResult> {
  requirePostSlug(input.slug);
  const record = await deps.posts.find(input.slug);
  if (!record) throw new AppError("POST_NOT_FOUND", 404, "포스트를 찾을 수 없습니다");

  const at = input.now.toISOString();
  const events = await readEventsForWrite(deps.postEvents, input.slug);
  // 로그가 없는 글(이관 글)은 frontmatter.status 가 현재 단계다(C9K-366). 거절하지 않고 그 상태로 판단한다.
  // 로그와 frontmatter 가 어긋나면 아무것도 쓰기 전에 409 다(frontmatter 정본, ADR-044 결정 1)
  const current = requireConsistentState(input.slug, events, record.frontmatter.status);

  const command = { type: input.event, at } as PostCommand;
  const decision = decide(current, command);
  if (!decision.ok) {
    throw new AppError("POST_TRANSITION_INVALID", 409, decision.error);
  }
  // 허용된 전이일 때만 로그에 들인다 - 거절된 전이가 created 하나를 흘리지 않게 한다
  await adoptLegacyPost(deps.postEvents, record, events, at);

  // decide가 이미 검증했으므로 nextState는 null이 될 수 없다 - 표를 다시 접지 않고
  // 그 결과를 그대로 따라간다. events 배열을 append 뒤에 재사용하면 어댑터가 같은
  // 배열을 참조로 돌려줄 때(in-memory 구현 등) 이벤트가 중복으로 보일 수 있다.
  let next = current;
  for (const event of decision.events) {
    await deps.postEvents.append(input.slug, event);
    next = nextState(next, event.type) ?? next;
  }

  await deps.posts.save({
    ...record,
    frontmatter: { ...record.frontmatter, status: frontmatterStatus(next), updatedAt: at },
  });

  return { state: next, event: decision.events[decision.events.length - 1] };
}
