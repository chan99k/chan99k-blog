"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import pkg from "../../../package.json";
import type { RouteInfo } from "@/lib/routeInfo";
import { RssIcon } from "./icons";
import { useShellIndex } from "./useShellIndex";

const CATEGORY_LABELS: Record<string, string> = {
  spring: "스프링",
  kotlin: "코틀린",
  java: "자바",
  architecture: "아키텍처",
  payment: "결제",
  security: "보안",
  infra: "인프라",
  frontend: "프론트엔드",
  cs: "CS 기초",
  algorithm: "알고리즘",
  retro: "회고",
};

/** 글 본문 기준 스크롤 진행률(%) — 포스트 페이지에서만 추적한다 */
function useReadingProgress(enabled: boolean) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      if (scrollable <= 0) {
        setProgress(100);
        return;
      }
      setProgress(Math.min(100, Math.max(0, Math.round((window.scrollY / scrollable) * 100))));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [enabled]);

  return progress;
}

/** 하단 상태줄 — 데스크탑/태블릿 전용(모바일은 숨김), 높이 28px */
export default function BottomBar({ info }: { info: RouteInfo }) {
  const isPost = info.kind === "blogPost";
  const progress = useReadingProgress(isPost);
  const isDev = process.env.NODE_ENV === "development";
  const index = useShellIndex();
  const post = isPost ? index?.posts.find((p) => p.slug === info.slug) : undefined;

  const locationLabel = (() => {
    switch (info.kind) {
      case "home":
        return "면접 연습";
      case "today":
        return "오늘의 질문";
      case "blogList":
        return "blog";
      case "blogCategory":
        return `blog / ${CATEGORY_LABELS[info.category] ?? info.category}`;
      case "blogTag":
        return `blog / #${info.tag}`;
      case "blogPost":
        return post ? `blog / ${CATEGORY_LABELS[post.category] ?? post.category} / ${post.title}` : "blog";
      case "projectsList":
        return "projects";
      case "projectDetail":
        return `projects / ${info.slug}`;
      default:
        return "chan99k's";
    }
  })();

  // 문서 전체가 window 스크롤을 쓰는 레이아웃이라, 하단 상태줄이 그냥 본문 뒤에
  // 이어 붙으면 글이 길 때 스크롤을 끝까지 내려야만 보인다(초기 스크린샷에서
  // 아예 안 보였던 원인). position: fixed로 뷰포트 바닥에 항상 고정한다 —
  // 그만큼의 여백은 AppShell이 본문 쪽에 padding-bottom으로 되돌려준다.
  return (
    <footer
      className="hidden md:flex"
      style={{
        position: "fixed",
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        height: "var(--height-bottombar)",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "16px",
        padding: "0 16px",
        borderTop: "1px solid var(--border-subtle)",
        background: "var(--bg-surface)",
        fontFamily: "var(--font-code)",
        fontSize: "11px",
        color: "var(--text-muted)",
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, overflow: "hidden" }}>
        <span className="truncate">{locationLabel}</span>
        {isDev && (
          <span
            className="rounded-[var(--radius-sm)] border border-[var(--accent)] px-1.5 text-[var(--accent)]"
            style={{ lineHeight: "16px" }}
          >
            미리보기: 초안 포함
          </span>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexShrink: 0 }}>
        {isPost && post && (
          <>
            <span>{progress}%</span>
            <span>{post.readingTime}분 읽기</span>
          </>
        )}
        <Link
          href="/feed.xml"
          className="flex items-center gap-1 transition-colors hover:text-[var(--accent)]"
          aria-label="RSS 피드"
        >
          <RssIcon />
          RSS
        </Link>
        <span>v{pkg.version}</span>
      </div>
    </footer>
  );
}
