"use client";

import { useEffect, useMemo, useState } from "react";
import ChatBar from "@/components/chat/ChatBar";
import { getRouteInfo, hidesRail, panelView, showsChatBar } from "@/lib/routeInfo";
import LandingRail from "./LandingRail";
import MobileTopBar from "./MobileTopBar";
import ReadingProgress from "./ReadingProgress";
import ShellNav from "./ShellNav";
import { useShellPathname } from "./useShellPathname";

/**
 * 앱 셸: 레일, 메뉴 패널, 본문, 그리고 본문 아래에 떠 있는 채팅바(C9K-412 결정 1).
 *
 * 무엇을 보일지는 경로 판단 하나(getRouteInfo)에서 나온다. 조각마다 pathname 을 다시
 * 파싱하지 않는다(src/lib/routeInfo.ts). 오른쪽 사이드바와 하단 상태줄, 데스크톱 상단바는 없다.
 *
 * 페이지 전체가 window 스크롤을 쓴다. 레일과 패널은 화면에 붙어 있고(sticky) 본문만 흐른다.
 * 면접 화면(/interview)이 풀 높이를 차지해야 하는 계약은 main 의 flex 열로 잇는다.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = useShellPathname();
  const info = useMemo(() => getRouteInfo(pathname), [pathname]);
  const view = panelView(info);
  const chatBar = showsChatBar(info);

  // /write 미리보기 iframe 안에서는 글 페이지가 셸까지 함께 그려져 "사이트 속 사이트"처럼
  // 보였다. SSR 과 최초 렌더에서는 항상 top 이므로 false 로 시작해 하이드레이션 불일치가 없고,
  // 마운트 후에만 iframe 여부를 확정한다.
  const [isEmbedded, setIsEmbedded] = useState(false);
  useEffect(() => {
    // 마운트 후 iframe 여부를 1회 동기화하는 의도된 단발성 재렌더
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsEmbedded(window.self !== window.top);
  }, []);

  if (isEmbedded) {
    return <>{children}</>;
  }

  return (
    <div className="shell-root">
      <MobileTopBar view={view} chatBar={chatBar} />
      {info.kind === "blogPost" && <ReadingProgress />}

      <div className="shell-body">
        {hidesRail(info) ? <LandingRail /> : <ShellNav view={view} chatBar={chatBar} />}

        <main className="shell-main">
          {children}
          {/* 본문의 마지막 자식으로 두고 sticky 로 화면 아래에 붙인다. 본문 폭의 가운데에 오고,
              레일이나 패널이 본문을 밀면 함께 밀린다 */}
          {chatBar && <ChatBar />}
        </main>
      </div>
    </div>
  );
}
