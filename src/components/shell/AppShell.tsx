"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import SearchPalette from "@/components/search/SearchPalette";
import { getRouteInfo, showsLeftSidebar, showsRightSidebar, showsTabs, topBarHiddenFrom, type Breakpoint } from "@/lib/routeInfo";
import LeftRail from "./LeftRail";
import MobileTopBar from "./MobileTopBar";
import Sidebar from "./Sidebar";
import RightSidebar from "./RightSidebar";
import BottomBar from "./BottomBar";
import TabsRow from "./TabsRow";

/**
 * 상단바가 레일과 함께 보이는 구간(md 이상, 상단바가 사라지기 전)에서만 레일을 상단바 높이만큼
 * 내린다. 레일은 뷰포트 기준 sticky 라서 그대로 두면 스크롤 0 에서 시작점이 상단바만큼 밀려
 * 맨 아래 아이콘(프로필)이 고정 하단바 뒤로 가려진다. Tailwind 는 클래스를 정적으로 찾으므로
 * 문자열을 통째로 적는다.
 */
const RAIL_OFFSET_CLASS: Record<Breakpoint, string> = {
  md: "",
  lg: "md:[--rail-offset:var(--height-topbar)] lg:[--rail-offset:0px]",
  xl: "md:[--rail-offset:var(--height-topbar)] xl:[--rail-offset:0px]",
};

/**
 * 워크벤치형 앱 셸.
 *
 * 레일/사이드바/탭/바텀바를 한 경로 판단(getRouteInfo) 기준으로 조립한다 —
 * 각 조각이 pathname을 각자 또 파싱하지 않는다(src/lib/routeInfo.ts 참고).
 *
 * 면접 진입 화면(/interview)은 이 셸 안에서도 풀 높이를 유지해야 한다 — main에
 * flex:1 + flex-column을 그대로 걸어 기존 계약(flex-1 체인)을 잇는다.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const info = useMemo(() => getRouteInfo(pathname ?? "/"), [pathname]);

  const leftSidebarVariant =
    info.kind === "projectsList" || info.kind === "projectDetail" ? "projects" : "blog";

  // /write 미리보기 iframe 안에서는 글 페이지가 셸(레일·사이드바·상단바·하단바)까지
  // 함께 그려져 "사이트 속 사이트"처럼 보였다 — SSR·최초 렌더에서는 항상 top이므로
  // false로 시작해 하이드레이션 불일치가 없고, 마운트 후에만 iframe 여부를 확정한다.
  const [isEmbedded, setIsEmbedded] = useState(false);
  useEffect(() => {
    // 마운트 후 iframe 여부를 1회 동기화하는 의도된 단발성 재렌더 (useCollapsed와 같은 패턴)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsEmbedded(window.self !== window.top);
  }, []);

  if (isEmbedded) {
    return <>{children}</>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <MobileTopBar info={info} />

      <div
        className={`md:pb-[var(--height-bottombar)] ${RAIL_OFFSET_CLASS[topBarHiddenFrom(info)]}`}
        style={{ display: "flex", flex: 1, minHeight: 0 }}
      >
        <LeftRail />

        {showsLeftSidebar(info) && <Sidebar variant={leftSidebarVariant} />}

        <main
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
            overflowX: "hidden",
          }}
        >
          {showsTabs(info) && (
            <div className="px-[var(--spacing-page-mobile)] pt-6 md:px-[var(--spacing-page)]">
              {/* useSearchParams를 쓰므로 정적 export에서 Suspense 경계가 필요하다 (frontend.md) */}
              <Suspense fallback={null}>
                <TabsRow />
              </Suspense>
            </div>
          )}
          {children}
        </main>

        {showsRightSidebar(info) && <RightSidebar info={info} />}
      </div>

      <BottomBar info={info} />
      <SearchPalette />
    </div>
  );
}
