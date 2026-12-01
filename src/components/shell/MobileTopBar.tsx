"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { RouteInfo } from "@/lib/routeInfo";
import { showsLeftSidebar, topBarHiddenFrom, type Breakpoint } from "@/lib/routeInfo";
import { CloseIcon, HomeIcon, MenuIcon, PostIcon, ProfileIcon, ProjectIcon, SearchIcon, TocIcon, TodayIcon } from "./icons";
import MenuThemeRow from "./MenuThemeRow";
import SidebarContent from "./SidebarContent";
import { PostPageContent } from "./RightSidebar";

/**
 * `hiddenClass`는 이 시트를 여는 버튼이 사라지는 폭의 클래스다. 시트만 남고 버튼이 없는
 * 구간이 생기지 않게 둘을 맞춘다. Tailwind 는 클래스를 정적으로 찾으므로 통째로 넘긴다.
 */
function Sheet({
  open,
  onClose,
  title,
  hiddenClass,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hiddenClass: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className={`fixed inset-0 z-[90] ${hiddenClass}`}>
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute left-0 right-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-[var(--radius-xl)] p-4"
        style={{ background: "var(--bg-surface)" }}
      >
        <div className="mb-3 flex items-center justify-between">
          <span
            className="text-meta uppercase tracking-label text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            {title}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="shell-rail-icon"
            style={{ width: 32, height: 32 }}
          >
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * 전역 메뉴 목록 — 레일(md 이상)이 없는 폰에서만 쓴다. LeftRail과 같은 경로 판정을 쓴다.
 * 홈, 소개, 오늘의 질문처럼 좌측 사이드바가 없는 페이지에서도 사이트 안을 오갈 수 있게 한다.
 */
function GlobalNavList({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname() ?? "/";
  const items = [
    { href: "/", label: "홈 (면접 연습)", icon: <HomeIcon />, active: pathname === "/" },
    { href: "/blog", label: "글", icon: <PostIcon />, active: pathname === "/blog" || pathname.startsWith("/blog/") },
    { href: "/projects", label: "프로젝트", icon: <ProjectIcon />, active: pathname === "/projects" || pathname.startsWith("/projects/") },
    { href: "/today", label: "오늘의 질문", icon: <TodayIcon />, active: pathname === "/today" },
    { href: "/about-me", label: "프로필", icon: <ProfileIcon />, active: pathname === "/about-me" },
  ];
  return (
    <nav aria-label="주 메뉴" className="md:hidden">
      <ul>
        {items.map((it) => (
          <li key={it.href}>
            <Link
              href={it.href}
              onClick={onNavigate}
              aria-current={it.active ? "page" : undefined}
              className="flex min-h-11 items-center gap-3 rounded-[var(--radius-md)] px-2 text-body text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] aria-[current=page]:text-[var(--accent)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              {it.icon}
              {it.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * 좁은 화면 상단바. 보이는 범위는 이 화면에 사이드바가 자리를 잡는 폭에 맞춘다.
 * - 메뉴 버튼: 폰(<768)에서는 모든 페이지에 있다(전역 메뉴). 좌측 사이드바가 있는 페이지는
 *   그 사이드바가 나오기 전(<1024)까지 이 버튼으로 분류 목록도 연다.
 * - 목차 버튼: 우측 사이드바가 나오기 전(<1280)까지 글 상세에서 쓴다.
 * - 상단바 자체: 위 두 버튼 중 하나라도 필요한 폭까지만 보인다.
 */
const BREAKPOINT_PX: Record<Breakpoint, number> = { md: 768, lg: 1024, xl: 1280 };
const HIDDEN_CLASS: Record<Breakpoint, string> = { md: "md:hidden", lg: "lg:hidden", xl: "xl:hidden" };

export default function MobileTopBar({ info }: { info: RouteInfo }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);

  const sidebarVariant = info.kind === "projectsList" || info.kind === "projectDetail" ? "projects" : "blog";
  const hasLeftSidebar = showsLeftSidebar(info);
  const hasToc = info.kind === "blogPost";

  // Tailwind는 클래스 문자열을 정적으로 찾으므로 조합하지 않고 통째로 적는다(HIDDEN_CLASS).
  const barHiddenFrom = HIDDEN_CLASS[topBarHiddenFrom(info)];
  const menuHiddenFromBp: Breakpoint = hasLeftSidebar ? "lg" : "md";
  const menuHiddenFrom = HIDDEN_CLASS[menuHiddenFromBp];

  // 시트를 연 채로 폭이 버튼이 사라지는 구간까지 넓어지면 열림 상태를 버린다. CSS 로만 숨기면
  // 상태가 남아 다시 좁힐 때 시트가 저절로 다시 뜬다.
  useEffect(() => {
    const menuQuery = window.matchMedia(`(min-width: ${BREAKPOINT_PX[menuHiddenFromBp]}px)`);
    const tocQuery = window.matchMedia(`(min-width: ${BREAKPOINT_PX.xl}px)`);
    const closeMenu = (e: MediaQueryListEvent) => e.matches && setMenuOpen(false);
    const closeToc = (e: MediaQueryListEvent) => e.matches && setTocOpen(false);
    menuQuery.addEventListener("change", closeMenu);
    tocQuery.addEventListener("change", closeToc);
    return () => {
      menuQuery.removeEventListener("change", closeMenu);
      tocQuery.removeEventListener("change", closeToc);
    };
  }, [menuHiddenFromBp]);

  return (
    <>
      <div
        className={`flex ${barHiddenFrom} md:sticky md:top-0 md:z-30`}
        style={{
          height: "var(--height-topbar)",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 16px",
          borderBottom: "1px solid var(--border-subtle)",
          background: "var(--bg-surface)",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="메뉴 열기"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className={`shell-rail-icon ${menuHiddenFrom}`}
            style={{ width: 36, height: 36 }}
          >
            <MenuIcon />
          </button>
          <Link
            href="/"
            style={{
              fontFamily: "var(--font-label)",
              fontWeight: 700,
              fontSize: "16px",
              color: "var(--text-primary)",
            }}
          >
            chan99k<span style={{ marginLeft: "-0.2em", color: "var(--accent)", fontStyle: "italic", fontWeight: 400 }}>&apos;s</span>
          </Link>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          {hasToc && (
            <button
              type="button"
              onClick={() => setTocOpen(true)}
              aria-label="목차 열기"
              aria-haspopup="dialog"
              aria-expanded={tocOpen}
              className="shell-rail-icon xl:hidden"
              style={{ width: 36, height: 36 }}
            >
              <TocIcon />
            </button>
          )}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("open-search"))}
            aria-label="검색 열기 (⌘K)"
            className="shell-rail-icon"
            style={{ width: 36, height: 36 }}
          >
            <SearchIcon />
          </button>
        </div>
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="메뉴" hiddenClass={menuHiddenFrom}>
        <GlobalNavList onNavigate={() => setMenuOpen(false)} />
        {/* 레일이 없는 폰(<md)에서만 — md 이상은 레일에 테마 토글이 있다 */}
        <div className="md:hidden">
          <MenuThemeRow />
        </div>
        {hasLeftSidebar && (
          <div className="md:mt-0 mt-3 border-t border-[var(--border-subtle)] pt-3 md:border-t-0 md:pt-0">
            <SidebarContent variant={sidebarVariant} onNavigate={() => setMenuOpen(false)} />
          </div>
        )}
      </Sheet>

      {hasToc && info.kind === "blogPost" && (
        <Sheet open={tocOpen} onClose={() => setTocOpen(false)} title="목차" hiddenClass="xl:hidden">
          <PostPageContent slug={info.slug} />
        </Sheet>
      )}
    </>
  );
}
