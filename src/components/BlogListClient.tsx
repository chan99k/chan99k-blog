"use client";

import { useState } from "react";
import {
  CATEGORIES,
  type Category,
  type Post,
} from "@/lib/content";
import PostListItem from "./PostListItem";

type BlogListClientProps = {
  initialPosts: Post[];
  categoryCounts: Record<Category, number>;
  totalCount: number;
};

/**
 * 블로그 목록 클라이언트 컴포넌트 — 카테고리 필터링 인터랙션
 */
export default function BlogListClient({
  initialPosts,
  categoryCounts,
  totalCount,
}: BlogListClientProps) {
  const [selectedCategory, setSelectedCategory] = useState<Category | "all">(
    "all",
  );

  const displayPosts =
    selectedCategory === "all"
      ? initialPosts
      : initialPosts.filter((post) => post.category === selectedCategory);

  return (
    <div
      className="blog-layout"
      style={{
        display: "flex",
        width: "100%",
        maxWidth: "var(--width-wide)",
        margin: "0 auto",
      }}
    >
      {/* 사이드바 — Desktop sticky, Mobile horizontal chips */}
      <aside
        className="category-sidebar"
        style={{
          width: "220px",
          flexShrink: 0,
          position: "sticky",
          top: "72px", // nav height (56px) + margin
          height: "fit-content",
          borderRight: "1px solid var(--border)",
          paddingRight: "24px",
          marginRight: "24px",
        }}
      >
        <h2
          style={{
            fontFamily: "var(--font-code)",
            fontSize: "var(--font-size-meta)",
            letterSpacing: "var(--letter-spacing-label)",
            textTransform: "uppercase",
            color: "var(--text-muted)",
            marginBottom: "16px",
          }}
        >
          {"// categories"}
        </h2>

        {/* 전체 보기 */}
        <button
          onClick={() => setSelectedCategory("all")}
          className="category-item"
          style={{
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "8px 12px",
            background: "transparent",
            border: "none",
            borderRadius: "var(--radius-sm)",
            cursor: "pointer",
            fontFamily: "var(--font-code)",
            fontSize: "var(--font-size-body)",
            color:
              selectedCategory === "all"
                ? "var(--accent)"
                : "var(--text-secondary)",
            fontWeight: selectedCategory === "all" ? 700 : 400,
            transition: "background 100ms ease, color 150ms ease",
            marginBottom: "4px",
          }}
        >
          <span>전체</span>
          <span
            style={{
              fontFamily: "var(--font-code)",
              fontSize: "var(--font-size-meta)",
              color: "var(--text-muted)",
            }}
          >
            {totalCount}
          </span>
        </button>

        {/* 카테고리 목록 */}
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className="category-item"
            style={{
              width: "100%",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 12px",
              background: "transparent",
              border: "none",
              borderRadius: "var(--radius-sm)",
              cursor: "pointer",
              fontFamily: "var(--font-code)",
              fontSize: "var(--font-size-body)",
              color:
                selectedCategory === cat
                  ? "var(--accent)"
                  : "var(--text-secondary)",
              fontWeight: selectedCategory === cat ? 700 : 400,
              transition: "background 100ms ease, color 150ms ease",
              marginBottom: "4px",
            }}
          >
            <span>{cat}</span>
            <span
              style={{
                fontFamily: "var(--font-code)",
                fontSize: "var(--font-size-meta)",
                color: "var(--text-muted)",
              }}
            >
              {categoryCounts[cat]}
            </span>
          </button>
        ))}
      </aside>

      {/* 모바일 카테고리 칩 (horizontal scroll) */}
      <div
        className="category-chips"
        style={{
          display: "none",
          gap: "8px",
          overflowX: "auto",
          marginBottom: "24px",
          paddingBottom: "8px",
        }}
      >
        <button
          onClick={() => setSelectedCategory("all")}
          style={{
            fontFamily: "var(--font-code)",
            fontSize: "var(--font-size-meta)",
            letterSpacing: "var(--letter-spacing-label)",
            padding: "6px 12px",
            background:
              selectedCategory === "all"
                ? "var(--accent)"
                : "var(--bg-subtle)",
            color:
              selectedCategory === "all"
                ? "var(--bg-surface)"
                : "var(--text-secondary)",
            border: "none",
            borderRadius: "var(--radius-pill)",
            cursor: "pointer",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          전체 ({totalCount})
        </button>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            style={{
              fontFamily: "var(--font-code)",
              fontSize: "var(--font-size-meta)",
              letterSpacing: "var(--letter-spacing-label)",
              padding: "6px 12px",
              background:
                selectedCategory === cat ? "var(--accent)" : "var(--bg-subtle)",
              color:
                selectedCategory === cat
                  ? "var(--bg-surface)"
                  : "var(--text-secondary)",
              border: "none",
              borderRadius: "var(--radius-pill)",
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {cat} ({categoryCounts[cat]})
          </button>
        ))}
      </div>

      {/* 메인 컨텐츠 */}
      <main style={{ flex: 1, minWidth: 0 }}>
        {/* 헤더 */}
        <header style={{ marginBottom: "32px" }}>
          <p
            style={{
              fontFamily: "var(--font-code)",
              fontSize: "var(--font-size-meta)",
              letterSpacing: "var(--letter-spacing-label)",
              textTransform: "uppercase",
              color: "var(--text-muted)",
              marginBottom: "8px",
            }}
          >
            {"// blog"}
          </p>
          <h1
            style={{
              fontFamily: "var(--font-heading)",
              fontSize: "var(--font-size-section)",
              fontWeight: 700,
              letterSpacing: "var(--letter-spacing-title)",
              lineHeight: "var(--line-height-tight)",
              color: "var(--text-primary)",
            }}
          >
            {selectedCategory === "all"
              ? "모든 글"
              : `${selectedCategory} 글`}
          </h1>
        </header>

        {/* 포스트 리스트 */}
        {displayPosts.length === 0 ? (
          <div
            style={{
              padding: "48px 0",
              textAlign: "center",
              fontFamily: "var(--font-body)",
              fontSize: "var(--font-size-body)",
              color: "var(--text-muted)",
            }}
          >
            아직 작성된 글이 없습니다.
          </div>
        ) : (
          <div>
            {displayPosts.map((post) => (
              <PostListItem key={post.slug} post={post} />
            ))}
          </div>
        )}
      </main>

      <style jsx>{`
        .category-item:hover {
          background: var(--bg-subtle);
        }

        /* 셸 패딩 — Nav·Footer 와 같은 기준선을 쓴다 */
        .blog-layout {
          padding: 48px var(--spacing-page-mobile);
        }
        @media (min-width: 768px) {
          .blog-layout {
            padding: 48px var(--spacing-page);
          }
        }

        /* Desktop: 사이드바 표시, chips 숨김 */
        @media (min-width: 768px) {
          .category-sidebar {
            display: block;
          }
          .category-chips {
            display: none !important;
          }
        }

        /* Mobile: 세로 레이아웃, 사이드바 숨김, chips 표시 */
        @media (max-width: 767px) {
          .blog-layout {
            flex-direction: column;
          }
          .category-sidebar {
            display: none;
          }
          .category-chips {
            display: flex !important;
          }
        }

        /* 스크롤바 커스터마이징 (webkit) */
        .category-chips::-webkit-scrollbar {
          height: 4px;
        }
        .category-chips::-webkit-scrollbar-track {
          background: transparent;
        }
        .category-chips::-webkit-scrollbar-thumb {
          background: var(--border);
          border-radius: 2px;
        }
      `}</style>
    </div>
  );
}
