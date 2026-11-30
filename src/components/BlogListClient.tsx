"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Post, Project } from "@/lib/content";
import PostCard from "./PostCard";
import PostListItem from "./PostListItem";

type BlogListClientProps = {
  posts: Post[];
  projects: Project[];
};

/**
 * /blog 메인 목록. 좌측 카테고리 탐색은 셸의 Sidebar가 맡는다(중복 제거) —
 * 여기는 AppShell의 TabsRow가 쓰는 ?view= 쿼리로 세 가지 보기를 전환한다.
 *
 *   view=all(기본)     전체 포스트, 카드 그리드/리스트
 *   view=project       프로젝트별로 묶어서
 *   view=tag           태그별로 묶어서(글이 2개 이상 달린 태그 우선)
 */
function BlogListBody({ posts, projects }: BlogListClientProps) {
  const searchParams = useSearchParams();
  const view = searchParams.get("view") ?? "all";

  if (view === "project") {
    const byProject = new Map<string, Post[]>();
    const noProject: Post[] = [];
    for (const post of posts) {
      if (post.project) {
        byProject.set(post.project, [...(byProject.get(post.project) ?? []), post]);
      } else {
        noProject.push(post);
      }
    }

    return (
      <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] pb-12 md:px-[var(--spacing-page)]">
        {projects.map((project) => {
          const projectPosts = byProject.get(project.slug) ?? [];
          if (projectPosts.length === 0) return null;
          return (
            <section key={project.slug} className="mb-12">
              <div className="mb-4 flex items-baseline gap-3 border-b border-[var(--border-subtle)] pb-3">
                <Link
                  href={project.permalink}
                  className="text-post font-bold text-[var(--text-primary)] transition-colors hover:text-[var(--accent)]"
                  style={{ fontFamily: "var(--font-heading)", wordBreak: "keep-all" }}
                >
                  {project.title}
                </Link>
                <span className="text-meta text-[var(--text-muted)]">({projectPosts.length})</span>
              </div>
              <div className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3">
                {projectPosts.map((post) => (
                  <PostCard key={post.slug} post={post} />
                ))}
              </div>
              <div className="md:hidden">
                {projectPosts.map((post) => (
                  <PostListItem key={post.slug} post={post} />
                ))}
              </div>
            </section>
          );
        })}
        {noProject.length > 0 && (
          <section>
            <div className="mb-4 border-b border-[var(--border-subtle)] pb-3 text-post font-bold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-heading)" }}>
              기타 ({noProject.length})
            </div>
            <div className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3">
              {noProject.map((post) => (
                <PostCard key={post.slug} post={post} />
              ))}
            </div>
            <div className="md:hidden">
              {noProject.map((post) => (
                <PostListItem key={post.slug} post={post} />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  if (view === "tag") {
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const tag of post.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const tags = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);

    return (
      <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] pb-12 md:px-[var(--spacing-page)]">
        {tags.length === 0 ? (
          <div className="py-24 text-center text-body text-[var(--text-muted)]">아직 태그가 없습니다.</div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {tags.map(([tag, count]) => (
              <Link
                key={tag}
                href={`/blog/tag/${encodeURIComponent(tag)}`}
                className="rounded-[var(--radius-pill)] border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2 text-body text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                style={{ fontFamily: "var(--font-code)" }}
              >
                #{tag} <span className="text-[var(--text-muted)]">{count}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    );
  }

  // view === "all"
  return (
    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] pb-12 md:px-[var(--spacing-page)]">
      {posts.length === 0 ? (
        <div className="py-24 text-center text-body text-[var(--text-muted)]">
          아직 작성된 글이 없습니다.
        </div>
      ) : (
        <>
          <div className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3">
            {posts.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
          <div className="md:hidden">
            {posts.map((post) => (
              <PostListItem key={post.slug} post={post} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 목록 화면 자체에는 제목이 없어 스크린리더용 제목만 둔다 (보이는 탭 행이 제목 역할).
 * 항목 제목이 h3 이라 h1 바로 아래에 h2 를 끼워 단계를 건너뛰지 않게 한다.
 */
export default function BlogListClient(props: BlogListClientProps) {
  return (
    <>
      <h1 className="sr-only">블로그 글</h1>
      <h2 className="sr-only">글 목록</h2>
      <BlogListBody {...props} />
    </>
  );
}
