"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import SidebarContent from "./SidebarContent";
import { useCollapsed } from "./useCollapsed";

/**
 * 데스크탑(>=1024px) 좌측 컨텍스트 사이드바. 그보다 좁으면 본문이 640px 아래로 줄어 MobileTopBar의 메뉴 시트가 대신한다. 접힘 상태는
 * localStorage("shell-sidebar-left-collapsed")에 기억된다.
 */
export default function Sidebar({ variant }: { variant: "blog" | "projects" }) {
  const { collapsed, toggle } = useCollapsed("shell-sidebar-left-collapsed");

  if (collapsed) {
    return (
      <div
        className="hidden lg:flex"
        style={{ flexDirection: "column", alignItems: "center", paddingTop: "12px" }}
      >
        <button
          type="button"
          onClick={toggle}
          className="shell-rail-icon"
          aria-label="사이드바 펼치기"
        >
          <ChevronRightIcon />
        </button>
      </div>
    );
  }

  return (
    <aside
      className="hidden lg:block"
      aria-label="분류 탐색"
      style={{
        width: "var(--width-sidebar)",
        flexShrink: 0,
        borderRight: "1px solid var(--border-subtle)",
        background: "var(--bg-surface)",
        overflowY: "auto",
        padding: "16px 12px",
      }}
    >
      <button type="button" onClick={toggle} className="shell-rail-icon mb-2" aria-label="사이드바 접기">
        <ChevronLeftIcon />
        <span className="shell-tooltip" role="tooltip">
          접기
        </span>
      </button>
      <SidebarContent variant={variant} />
    </aside>
  );
}
