import type { Metadata } from "next";
import { Suspense } from "react";
import InterviewScreen from "@/components/interview/InterviewScreen";

/**
 * 면접 연습 (owner 전용, ADR-045 결정 1). 검색엔진에 올릴 이유가 없고 sitemap 에도 넣지 않는다.
 *
 * 이 페이지는 정적 자산이라 누구에게나 내려간다. 막는 것은 두 겹이다. Cloudflare Access 가
 * `/interview*` 경로를 가로막고(설정은 저장소 밖), 그와 상관없이 면접 API(`/api/admin/interview/*`)
 * 가 owner 쿠키 없이는 답하지 않는다. 화면에는 지켜야 할 비밀이 없다.
 */
export const metadata: Metadata = {
  title: "면접 연습",
  robots: { index: false, follow: false },
};

export default function InterviewPage() {
  // useSearchParams(?q=)를 쓰는 화면이라 Suspense로 감싼다. 정적 export에서
  // 경계가 없으면 페이지 전체가 브라우저 렌더링으로 밀린다 (Next 16 문서)
  return (
    <Suspense fallback={null}>
      <InterviewScreen />
    </Suspense>
  );
}
