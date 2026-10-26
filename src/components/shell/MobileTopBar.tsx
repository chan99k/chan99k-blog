"use client";

import { useState } from "react";
import Link from "next/link";
import type { RouteInfo } from "@/lib/routeInfo";
import { showsLeftSidebar } from "@/lib/routeInfo";
import { CloseIcon, MenuIcon, SearchIcon, TocIcon } from "./icons";
import SidebarContent from "./SidebarContent";
import { PostPageContent } from "./RightSidebar";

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

/** 모바일(<768px) 상단바 — 메뉴(=좌측 사이드바 드로어), 검색, (글 페이지) 목차 */
export default function MobileTopBar({ info }: { info: RouteInfo }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);

  const sidebarVariant = info.kind === "projectsList" || info.kind === "projectDetail" ? "projects" : "blog";
  const hasLeftSidebar = showsLeftSidebar(info);
  const hasToc = info.kind === "blogPost";

  return (
    <>
      <div
        className="flex md:hidden"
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
          {hasLeftSidebar ? (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="메뉴 열기"
              className="shell-rail-icon"
              style={{ width: 36, height: 36 }}
            >
              <MenuIcon />
            </button>
          ) : null}
          <Link
            href="/"
            style={{
              fontFamily: "var(--font-heading)",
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
              className="shell-rail-icon"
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

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="메뉴">
        <SidebarContent variant={sidebarVariant} onNavigate={() => setMenuOpen(false)} />
      </Sheet>

      {hasToc && info.kind === "blogPost" && (
        <Sheet open={tocOpen} onClose={() => setTocOpen(false)} title="목차">
          <PostPageContent slug={info.slug} />
        </Sheet>
      )}
    </>
  );
}
