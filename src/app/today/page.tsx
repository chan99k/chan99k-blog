import type { Metadata } from "next";
import { Suspense } from "react";
import TodayQuestion from "@/components/today/TodayQuestion";

/**
 * 오늘의 질문 (owner 전용). 검색엔진에 올릴 이유가 없고 sitemap에도 넣지 않는다.
 * 데이터는 전부 브라우저가 /api/admin/drill/*에서 받는다. owner가 아니면 API가 막는다.
 */
export const metadata: Metadata = {
  title: "오늘의 질문",
  robots: { index: false, follow: false },
};

export default function TodayPage() {
  // useSearchParams(?d=)를 쓰는 화면이라 Suspense로 감싼다. 정적 export에서
  // 경계가 없으면 페이지 전체가 브라우저 렌더링으로 밀린다 (Next 16 문서)
  return (
    <Suspense fallback={null}>
      <TodayQuestion />
    </Suspense>
  );
}
