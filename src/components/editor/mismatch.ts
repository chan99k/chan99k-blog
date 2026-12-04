/**
 * 상태를 믿을 수 없는 글(기록 어긋남, 기록 깨짐)의 편집기 안내(C9K-366). 문구는 서버 409 와 같은
 * 도메인 함수(`stateMismatchNotice`, `eventsBrokenNotice`)에서 만든다.
 */
import { eventsBrokenNotice, stateMismatchNotice } from "@interview-domain/post/PostLifecycle";
import type { ReadPostResult } from "@/lib/adminApi";

type NoticeInput = Pick<ReadPostResult, "record" | "stateMismatch" | "eventsBroken">;

/**
 * 글을 (다시) 읽은 결과로 안내를 정한다. 어긋나 있으면 문구, 아니면 null.
 * 처음 열 때뿐 아니라 저장과 전이가 성공한 뒤에도 부른다 - 로그를 지우거나 status 를 맞춘 뒤 저장하면
 * 안내와 자동 저장 정지가 새로고침 없이 풀려야 한다.
 */
export function mismatchNoticeFor(result: NoticeInput): string | null {
  return result.stateMismatch ? stateMismatchNotice(result.record.slug, result.record.frontmatter.status) : null;
}

/** 이벤트 기록이 깨진 글의 안내. 깨지지 않았으면 null */
export function brokenNoticeFor(result: NoticeInput): string | null {
  return result.eventsBroken ? eventsBrokenNotice(result.record.slug) : null;
}

/** 편집기가 띄울 안내 하나. 둘 다 저장과 전이를 막으므로 같은 자리에 하나만 쓴다(깨짐이 먼저다 - 어긋남 판정 자체가 로그를 읽어야 한다) */
export function recordNoticeFor(result: NoticeInput): string | null {
  return brokenNoticeFor(result) ?? mismatchNoticeFor(result);
}
