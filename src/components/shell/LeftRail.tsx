"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  HomeIcon,
  PostIcon,
  ProjectIcon,
  SearchIcon,
  TodayIcon,
  WriteIcon,
  ProfileIcon,
} from "./icons";
import RailThemeToggle from "./RailThemeToggle";

type RailLinkProps = {
  href: string;
  label: string;
  active: boolean;
  children: React.ReactNode;
};

function RailLink({ href, label, active, children }: RailLinkProps) {
  return (
    <Link
      href={href}
      className="shell-rail-icon"
      aria-label={label}
      aria-current={active ? "page" : undefined}
    >
      {children}
      <span className="shell-tooltip" role="tooltip">
        {label}
      </span>
    </Link>
  );
}

/**
 * 좌측 아이콘 레일 — 데스크탑/태블릿(>=768px)에서만 보인다.
 * 모바일은 MobileTopBar가 대신한다.
 */
export default function LeftRail() {
  const pathname = usePathname();
  const isDev = process.env.NODE_ENV === "development";

  const isHome = pathname === "/";
  const isBlog = pathname === "/blog" || pathname.startsWith("/blog/");
  const isProjects = pathname === "/projects" || pathname.startsWith("/projects/");
  const isToday = pathname === "/today";
  const isWrite = pathname === "/write";
  const isAbout = pathname === "/about-me";

  return (
    <nav
      aria-label="주 메뉴"
      className="hidden md:flex"
      style={{
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        width: "var(--width-rail)",
        flexShrink: 0,
        height: "100%",
        borderRight: "1px solid var(--border-subtle)",
        background: "var(--bg-surface)",
        padding: "12px 0",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
        <Link
          href="/"
          aria-label="chan99k's 홈"
          className="mb-2 flex h-9 w-9 items-center justify-center rounded-md"
          style={{
            fontFamily: "var(--font-heading)",
            fontWeight: 700,
            fontSize: "14px",
            color: "var(--accent)",
          }}
        >
          c&apos;
        </Link>

        <RailLink href="/" label="홈 — 면접 연습" active={isHome}>
          <HomeIcon />
        </RailLink>
        <RailLink href="/blog" label="글" active={isBlog}>
          <PostIcon />
        </RailLink>
        <RailLink href="/projects" label="프로젝트" active={isProjects}>
          <ProjectIcon />
        </RailLink>
        <button
          type="button"
          className="shell-rail-icon"
          aria-label="검색 (⌘K)"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("open-search"));
          }}
        >
          <SearchIcon />
          <span className="shell-tooltip" role="tooltip">
            검색 ⌘K
          </span>
        </button>
        <RailLink href="/today" label="오늘의 질문" active={isToday}>
          <TodayIcon />
        </RailLink>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
        {isDev && (
          <RailLink href="/write" label="글쓰기 (dev)" active={isWrite}>
            <WriteIcon />
          </RailLink>
        )}
        <RailThemeToggle />
        <RailLink href="/about-me" label="프로필" active={isAbout}>
          <ProfileIcon />
        </RailLink>
      </div>
    </nav>
  );
}
