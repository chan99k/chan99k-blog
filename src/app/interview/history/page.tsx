import type { Metadata } from "next";
import { Suspense } from "react";
import HistoryScreen from "@/components/interview/history/HistoryScreen";

/**
 * 면접 기록 (owner 전용, ADR-045 결정 10). 지난 면접의 대화와 종료 리포트를 다시 읽는다.
 *
 * `/interview` 와 같은 방식으로 막는다. 이 페이지는 정적 자산이라 누구에게나 내려가고,
 * 기록은 `/api/admin/interview/history*` 가 owner 쿠키 없이는 내주지 않는다. Access 가
 * `/interview*` 에 걸려 있어 이 경로도 그 안에 든다(설정은 저장소 밖). 정적 HTML 에는
 * 기록의 내용이 한 글자도 없다.
 */
export const metadata: Metadata = {
  title: "면접 기록",
  robots: { index: false, follow: false },
};

export default function InterviewHistoryPage() {
  // useSearchParams(?s=)를 쓰는 화면이라 Suspense 로 감싼다 (`/interview` 와 같은 이유)
  return (
    <Suspense fallback={null}>
      <HistoryScreen />
    </Suspense>
  );
}
