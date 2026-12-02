import { drillDate } from "@interview-domain/drill/Drill";
import { findQuestion, type InterviewQuestion } from "@interview-domain/interview/Question";

/**
 * `/interview?q=` 가 무엇을 가리키는지 정한다(ADR-045 결정 1).
 *
 * q 자리에는 두 가지가 온다.
 * - 면접 질문의 id (워커 도메인 Question.ts 의 id). 그 질문이 화면에 고정된다.
 * - 오늘의 질문의 날짜(YYYY-MM-DD) 또는 `today`. 오늘의 질문은 따로 id 가 없고 날짜가
 *   자연키라서, 알림 링크는 날짜를 싣는다.
 *
 * 여기서 정하는 것은 화면뿐이다. 서버는 질문 id 를 자기 목록에서 다시 확정하고(ADR-037),
 * 날짜의 달력 검사도 API 가 한다.
 */
export type InterviewTarget =
  | { kind: "select" }
  | { kind: "question"; question: InterviewQuestion }
  | { kind: "today"; date: string; isToday: boolean }
  | { kind: "unknown" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 메뉴와 화면이 같이 쓰는 값. 날짜를 빌드 때 박으면 정적 HTML 에 빌드한 날이 남는다 */
export const TODAY_ALIAS = "today";

export function resolveInterviewTarget(q: string | null, now: Date): InterviewTarget {
  if (q === null || q === "") return { kind: "select" };
  const today = drillDate(now);
  if (q === TODAY_ALIAS) return { kind: "today", date: today, isToday: true };
  if (DATE.test(q)) return { kind: "today", date: q, isToday: q === today };
  const question = findQuestion(q);
  return question ? { kind: "question", question } : { kind: "unknown" };
}

/**
 * owner 로그인 주소. Access 를 통과한 뒤 지금 보던 주소로 돌아오게 한다.
 * 받는 쪽(워커 return-to.ts)이 같은 오리진의 경로만 받아들인다.
 */
export function loginHref(returnTo: string): string {
  return `/admin?next=${encodeURIComponent(returnTo)}`;
}
