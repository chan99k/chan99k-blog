"use client";

import Link from "next/link";
import type { Post } from "@/lib/content";

type PostListItemProps = {
  post: Post;
};

/**
 * 컴팩트 리스트 아이템 — Hacker News/lobste.rs 스타일
 *
 * 단일 행: 날짜 | 제목 + 요약 | 카테고리 태그
 * 호버: 배경 + 좌측 accent 보더
 */
export default function PostListItem({ post }: PostListItemProps) {
  const date = new Date(post.publishedAt).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  return (
    <>
      <Link
        href={post.permalink}
        className="post-list-item"
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: "16px",
          padding: "12px 0",
          borderBottom: "1px solid var(--border-subtle)",
          transition: "background 100ms ease",
        }}
      >
        {/* 날짜 (고정폭, 왼쪽 정렬) */}
        <time
          dateTime={post.publishedAt}
          className="plt-date"
          style={{
            fontFamily: "var(--font-code)",
            fontSize: "var(--text-meta)",
            letterSpacing: "var(--letter-spacing-label)",
            color: "var(--text-muted)",
            flexShrink: 0,
            width: "80px",
          }}
        >
          {date}
        </time>

        {/* 제목 + 요약 (플렉스 성장) */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
          }}
        >
          <h3
            className="plt-title"
            style={{
              fontFamily: "var(--font-heading)",
              fontSize: "var(--text-body)",
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            {post.title}
          </h3>
          <p
            className="plt-summary"
            style={{
              fontFamily: "var(--font-body)",
              fontSize: "var(--text-body)",
              color: "var(--text-muted)",
              marginTop: "2px",
            }}
          >
            {post.summary}
          </p>
        </div>

        {/* 메타 (오른쪽): 읽기시간 · 카테고리 · (프로젝트) · (초안) */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          <span
            style={{
              fontFamily: "var(--font-code)",
              fontSize: "var(--text-meta)",
              color: "var(--text-muted)",
            }}
          >
            {post.readingTime}분
          </span>
          <span
            style={{
              fontFamily: "var(--font-code)",
              fontSize: "var(--text-meta)",
              letterSpacing: "var(--letter-spacing-label)",
              color: "var(--text-secondary)",
              background: "var(--bg-subtle)",
              padding: "4px 8px",
              borderRadius: "var(--radius-sm)",
            }}
          >
            {post.category}
          </span>
          {post.status !== "published" && (
            <span
              style={{
                fontFamily: "var(--font-code)",
                fontSize: "var(--text-meta)",
                letterSpacing: "var(--letter-spacing-label)",
                color: "var(--accent)",
                border: "1px solid var(--accent)",
                padding: "3px 7px",
                borderRadius: "var(--radius-sm)",
              }}
            >
              초안
            </span>
          )}
        </div>
      </Link>

      <style jsx>{`
        .post-list-item:hover {
          background: var(--bg-subtle);
          border-left: 3px solid var(--accent);
          padding-left: 13px; /* 16px - 3px border */
        }

        /* 데스크탑 기본: 한 줄 말줄임 */
        .plt-title,
        .plt-summary {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        /* 모바일: 제목 한 줄 말줄임으로는 긴 제목끼리 구분이 안 됐다(같은 접두사만
           보임) — 2줄까지 허용하고, 요약도 자리가 남으면 1줄 보여준다. */
        @media (max-width: 767px) {
          .post-list-item {
            align-items: flex-start;
          }

          .plt-title {
            white-space: normal;
            text-overflow: clip;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            line-height: 1.3;
          }

          .plt-summary {
            white-space: normal;
            text-overflow: clip;
            display: -webkit-box;
            -webkit-line-clamp: 1;
            -webkit-box-orient: vertical;
          }
        }
      `}</style>
    </>
  );
}
