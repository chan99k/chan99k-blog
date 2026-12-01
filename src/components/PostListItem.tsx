"use client";

import Link from "next/link";
import type { Post } from "@/lib/content";

type PostListItemProps = {
  post: Post;
};

/**
 * 컴팩트 리스트 아이템 — Hacker News/lobste.rs 스타일
 *
 * 데스크탑(md 이상) 단일 행: 날짜 | 제목 + 요약 | 읽기시간, 카테고리
 * 폰(md 미만) 세로: 제목 / 요약 / 날짜, 읽기시간, 카테고리를 한 줄로 — 가로로 다 넣으면
 * 날짜가 두 줄로 쪼개지고 제목 폭이 150px 안팎으로 줄었다.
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
            whiteSpace: "nowrap",
          }}
        >
          {date}
        </time>

        {/* 제목 + 요약 (플렉스 성장) */}
        <div
          className="plt-body"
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
            }}
          >
            {post.summary}
          </p>
        </div>

        {/* 메타 (오른쪽): 읽기시간 · 카테고리 · (프로젝트) · (초안) */}
        <div className="plt-meta" style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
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
        :global(.post-list-item) {
          display: flex;
          align-items: baseline;
          gap: 16px;
          padding: 12px 0;
        }

        /* 날짜는 13자 고정폭 글꼴이라 약 97px 이다. 80px 로 고정하면 nowrap 인 글자가 칸을
           넘쳐 제목에 붙는다. 폭을 글자에 맡기면 고정폭이라 행 사이 정렬도 유지된다. */
        .plt-date {
          width: auto;
        }

        .plt-summary {
          margin-top: 2px;
        }

        /* Link 는 컴포넌트라 styled-jsx 스코프 클래스가 붙지 않는다 — :global 로 건다 */
        @media (hover: hover) {
          :global(.post-list-item:hover) {
            background: var(--bg-subtle);
            /* 좌측 accent 바. 가로 padding 이 0 이라 안쪽(inset)에 그리면 글자를 덮는다 —
               왼쪽 바깥(페이지 여백)에 그려 레이아웃도 글자도 건드리지 않는다 */
            box-shadow: -3px 0 0 0 var(--accent);
          }
        }

        /* 데스크탑 기본: 한 줄 말줄임 */
        .plt-title,
        .plt-summary {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        /* 폰: 제목, 요약, 메타 한 줄의 세로 구조. 제목 한 줄 말줄임으로는 긴 제목끼리
           구분이 안 됐다(같은 접두사만 보임) — 제목 2줄, 요약 2줄까지 허용한다.
           본문 래퍼는 display: contents 로 풀어 제목과 요약이 같은 그리드의 행이 되게 한다. */
        @media (max-width: 767px) {
          :global(.post-list-item) {
            display: grid;
            grid-template-columns: auto minmax(0, 1fr);
            grid-template-areas:
              "title title"
              "summary summary"
              "date meta";
            column-gap: 12px;
            row-gap: 4px;
            align-items: center;
            padding: 14px 0;
          }

          .plt-body {
            display: contents;
          }

          .plt-title {
            grid-area: title;
            white-space: normal;
            text-overflow: clip;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            line-height: 1.3;
          }

          .plt-summary {
            grid-area: summary;
            margin-top: 0;
            white-space: normal;
            text-overflow: clip;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
          }

          .plt-date {
            grid-area: date;
            width: auto;
            margin-top: 4px;
          }

          .plt-meta {
            grid-area: meta;
            margin-top: 4px;
            min-width: 0;
            flex-wrap: wrap; /* 초안 배지와 긴 카테고리가 겹쳐도 좁은 폭에서 줄바꿈한다 */
          }
        }
      `}</style>
    </>
  );
}
