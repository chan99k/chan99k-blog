"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { PanelView } from "@/lib/routeInfo";
import { requestChatBarFocus } from "@/components/chat/chatBarStore";
import {
  CloseIcon,
  HistoryIcon,
  HomeIcon,
  InterviewIcon,
  ReviewIcon,
  MenuIcon,
  PostIcon,
  ProjectIcon,
  SearchIcon,
} from "./icons";
import { PanelContent } from "./MenuPanel";
import MenuThemeRow from "./MenuThemeRow";
import { useOwnerHint } from "./useOwnerHint";
import { useShellPathname } from "./useShellPathname";

function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] md:hidden">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute left-0 right-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-[var(--radius-xl)] p-4"
        style={{ background: "var(--bg-surface)" }}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="shell-section-label" style={{ margin: 0 }}>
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

/** 전역 메뉴. 항목은 레일과 맞춘다(C9K-412 결정 9). 모의 면접, 승인, 면접 기록은 소유자에게만 보인다 */
function GlobalNavList({ onNavigate }: { onNavigate: () => void }) {
  const pathname = useShellPathname();
  const owner = useOwnerHint();
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  const items = [
    { href: "/", label: "홈", icon: <HomeIcon />, active: pathname === "/" },
    { href: "/projects", label: "프로젝트", icon: <ProjectIcon />, active: under("/projects") },
    { href: "/blog", label: "글", icon: <PostIcon />, active: under("/blog") },
    ...(owner
      ? [
          // 기록 화면(/interview/history)과 승인 화면(/interview/review)에서는 그 항목만 현재 위치로 표시한다
          {
            href: "/interview",
            label: "모의 면접",
            icon: <InterviewIcon />,
            active: under("/interview") && !under("/interview/history") && !under("/interview/review"),
          },
          {
            href: "/interview/review",
            label: "승인",
            icon: <ReviewIcon />,
            active: under("/interview/review"),
          },
          {
            href: "/interview/history",
            label: "면접 기록",
            icon: <HistoryIcon />,
            active: under("/interview/history"),
          },
        ]
      : []),
  ];
  return (
    <nav aria-label="주 메뉴">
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
 * 폰(md 미만)의 상단바. 레일과 메뉴 패널이 없는 폭에서 그 둘을 대신한다.
 * 데스크톱에는 상단바가 없다(C9K-407 결정 11). 메뉴 시트에는 전역 메뉴, 테마, 그리고
 * 그 화면의 메뉴 패널 내용(분류, 목차 등)이 함께 들어간다.
 */
export default function MobileTopBar({ view, chatBar }: { view: PanelView | null; chatBar: boolean }) {
  const pathname = useShellPathname();
  const [menuOpen, setMenuOpen] = useState(false);

  // 시트를 연 채로 레일이 나오는 폭까지 넓어지면 열림 상태를 버린다. CSS 로만 숨기면
  // 상태가 남아 다시 좁힐 때 시트가 저절로 다시 뜬다.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const close = (e: MediaQueryListEvent) => e.matches && setMenuOpen(false);
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, []);

  const close = () => setMenuOpen(false);

  return (
    <>
      <div className="shell-topbar flex md:hidden">
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="메뉴 열기"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className="shell-rail-icon"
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

        {chatBar && (
          <button
            type="button"
            onClick={requestChatBarFocus}
            aria-label="검색"
            className="shell-rail-icon"
            style={{ width: 36, height: 36 }}
          >
            <SearchIcon />
          </button>
        )}
      </div>

      <Sheet open={menuOpen} onClose={close} title="메뉴">
        <GlobalNavList onNavigate={close} />
        <MenuThemeRow />
        {view && (
          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <PanelContent key={pathname} view={view} onNavigate={close} />
          </div>
        )}
      </Sheet>
    </>
  );
}
