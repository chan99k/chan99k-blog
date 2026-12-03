import type { Metadata } from "next";
import ReviewScreen from "@/components/interview/review/ReviewScreen";

/**
 * 승인 화면 (owner 전용, ADR-045 결정 1, 조각 7b). 면접 답변에서 뽑은 표현 후보를 승인하거나 버린다.
 *
 * `/interview/history` 와 같은 방식으로 막는다. 이 페이지는 정적 자산이라 누구에게나 내려가고, 후보는
 * `/api/admin/interview/review*` 가 owner 쿠키 없이는 내주지 않는다. Access 가 `/interview*` 에 걸려 있어
 * 이 경로도 그 안에 든다(설정은 저장소 밖). 정적 HTML 에는 후보의 글자가 한 글자도 없다.
 */
export const metadata: Metadata = {
  title: "승인",
  robots: { index: false, follow: false },
};

export default function InterviewReviewPage() {
  return <ReviewScreen />;
}
