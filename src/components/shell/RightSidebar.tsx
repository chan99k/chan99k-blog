"use client";

import Link from "next/link";
import type { RouteInfo } from "@/lib/routeInfo";
import TableOfContents from "@/components/TableOfContents";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { useCollapsed } from "./useCollapsed";
import { useShellIndex, type ShellPost } from "./useShellIndex";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="mb-2 mt-6 text-meta uppercase tracking-label text-[var(--text-muted)]"
      style={{ fontFamily: "var(--font-code)" }}
    >
      {children}
    </div>
  );
}

/**
 * 글 상세 페이지의 우측 사이드바 내용 — 목차 + 이 프로젝트의 다른 글 +
 * 같은 분야 글. 데이터는 useShellIndex(이미 서버에서 걸러진 안전한 JSON)에서
 * 가져온다 — `@/lib/content`를 여기서 직접 import하지 않는다.
 */
export function PostPageContent({ slug }: { slug: string }) {
  const index = useShellIndex();
  const posts = index?.posts ?? [];
  const post = posts.find((p) => p.slug === slug);
  if (!post) return null;

  const projectPosts: ShellPost[] = post.project
    ? posts.filter((p) => p.project === post.project && p.slug !== slug)
    : [];
  const relatedPosts: ShellPost[] = posts
    .filter((p) => p.category === post.category && p.slug !== slug)
    .slice(0, 5);

  return (
    <div>
      {post.toc && post.toc.length > 0 && (
        <>
          <SectionLabel>{"// 목차"}</SectionLabel>
          <TableOfContents toc={post.toc} />
        </>
      )}

      {projectPosts.length > 0 && (
        <>
          <SectionLabel>{"// 이 프로젝트의 다른 글"}</SectionLabel>
          <ul className="space-y-2">
            {projectPosts.map((p) => (
              <li key={p.slug}>
                <Link
                  href={p.permalink}
                  className="block text-meta text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
                >
                  {p.title}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {relatedPosts.length > 0 && (
        <>
          <SectionLabel>{"// 같은 분야 글"}</SectionLabel>
          <ul className="space-y-2">
            {relatedPosts.map((p) => (
              <li key={p.slug}>
                <Link
                  href={p.permalink}
                  className="block text-meta text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
                >
                  {p.title}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function BlogListContent() {
  const index = useShellIndex();
  const posts = index?.posts ?? [];
  const tagCounts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const popularTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  return (
    <div>
      <SectionLabel>{"// 포트폴리오"}</SectionLabel>
      <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--bg-surface)] p-4">
        <p
          className="mb-3 text-body leading-relaxed text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          이 블로그는 채용 포트폴리오입니다. 어떤 사람인지, 무엇을 만들었는지도 함께 보세요.
        </p>
        <div className="flex flex-col gap-2">
          <Link
            href="/about-me"
            className="rounded-[var(--radius-sm)] border border-[var(--border)] px-3 py-2 text-center text-meta text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            프로필 보기
          </Link>
          <Link
            href="/projects"
            className="rounded-[var(--radius-sm)] border border-[var(--border)] px-3 py-2 text-center text-meta text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            프로젝트 보기
          </Link>
        </div>
      </div>

      {popularTags.length > 0 && (
        <>
          <SectionLabel>{"// 인기 태그"}</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {popularTags.map(([tag, count]) => (
              <Link
                key={tag}
                href={`/blog/tag/${encodeURIComponent(tag)}`}
                className="rounded-[var(--radius-sm)] bg-[var(--bg-subtle)] px-2 py-1 text-meta text-[var(--text-secondary)] transition-colors hover:text-[var(--accent)]"
                style={{ fontFamily: "var(--font-body)" }}
              >
                #{tag} <span className="text-[var(--text-muted)]">{count}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** 우측 사이드바 — 넓은 데스크탑(>=1280px) 전용, 접힘 상태 기억. 그보다 좁으면 글 상세의 목차는 MobileTopBar 시트로 간다 */
export default function RightSidebar({ info }: { info: RouteInfo }) {
  const { collapsed, toggle } = useCollapsed("shell-sidebar-right-collapsed");

  if (collapsed) {
    return (
      <div
        className="hidden xl:flex"
        style={{ flexDirection: "column", alignItems: "center", paddingTop: "12px" }}
      >
        <button
          type="button"
          onClick={toggle}
          className="shell-rail-icon tooltip-left"
          aria-label="우측 사이드바 펼치기"
        >
          <ChevronLeftIcon />
          <span className="shell-tooltip" role="tooltip">
            펼치기
          </span>
        </button>
      </div>
    );
  }

  return (
    <aside
      className="hidden xl:block"
      aria-label="글 정보"
      style={{
        width: "var(--width-sidebar-right)",
        flexShrink: 0,
        borderLeft: "1px solid var(--border-subtle)",
        background: "var(--bg-surface)",
        overflowY: "auto",
        padding: "16px 12px",
      }}
    >
      <button
        type="button"
        onClick={toggle}
        className="shell-rail-icon tooltip-left mb-2 ml-auto"
        aria-label="우측 사이드바 접기"
      >
        <ChevronRightIcon />
        <span className="shell-tooltip" role="tooltip">
          접기
        </span>
      </button>

      {info.kind === "blogPost" ? <PostPageContent slug={info.slug} /> : <BlogListContent />}
    </aside>
  );
}
