/**
 * 이벤트 기록과 frontmatter status 가 어긋난 글의 편집기 안내(C9K-366). 문구는 서버 409 와 같은
 * 도메인 함수(`stateMismatchNotice`)에서 만든다.
 */
import { stateMismatchNotice } from "@interview-domain/post/PostLifecycle";
import type { ReadPostResult } from "@/lib/adminApi";

/**
 * 글을 (다시) 읽은 결과로 안내를 정한다. 어긋나 있으면 문구, 아니면 null.
 * 처음 열 때뿐 아니라 저장과 전이가 성공한 뒤에도 부른다 - 로그를 지우거나 status 를 맞춘 뒤 저장하면
 * 안내와 자동 저장 정지가 새로고침 없이 풀려야 한다.
 */
export function mismatchNoticeFor(result: Pick<ReadPostResult, "record" | "stateMismatch">): string | null {
  return result.stateMismatch ? stateMismatchNotice(result.record.slug, result.record.frontmatter.status) : null;
}
