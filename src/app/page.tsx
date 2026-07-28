import type { Metadata } from "next";
import Link from "next/link";
import { createMetadata } from "@/lib/metadata";
import {
  getAllPosts,
  getFeaturedPosts,
  getAllProjects,
  getFeaturedProjects,
} from "@/lib/content";
import PostCard from "@/components/PostCard";
import ProjectCard from "@/components/ProjectCard";
import InterviewCTA from "@/components/InterviewCTA";

export const metadata: Metadata = createMetadata({
  title: "chan99k's",
  description:
    "Java/Spring 백엔드 개발자 chan99k의 기술 블로그 — 학습 기록과 피드백 루프",
  path: "/",
});

export default function HomePage() {
  const featuredPosts = getFeaturedPosts();
  const displayPosts =
    featuredPosts.length > 0 ? featuredPosts.slice(0, 2) : getAllPosts().slice(0, 2);

  const featuredProjects = getFeaturedProjects();
  const displayProjects =
    featuredProjects.length > 0
      ? featuredProjects.slice(0, 2)
      : getAllProjects().slice(0, 2);

  return (
    <div className="mx-auto max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)] md:py-16">
      {/* Hero — 코드 블록 스타일 identity */}
      <section className="animate-fade-in mb-16 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-8 shadow-sm">
        <div
          style={{ fontFamily: "var(--font-code)" }}
          className="space-y-3 text-body leading-relaxed"
        >
          <div>
            <span className="text-[var(--text-muted)]">{"// "}</span>
            <span className="text-[var(--text-secondary)]">developer</span>
          </div>
          <div>
            <span className="text-[var(--accent)]">const</span>
            <span className="text-[var(--text-primary)]"> chan99k </span>
            <span className="text-[var(--text-muted)]">= {"{"}</span>
          </div>
          <div className="pl-6">
            <span className="text-[var(--text-secondary)]">role</span>
            <span className="text-[var(--text-muted)]">: </span>
            <span className="text-[var(--accent)]">&quot;백엔드 개발자&quot;</span>
            <span className="text-[var(--text-muted)]">,</span>
          </div>
          <div className="pl-6">
            <span className="text-[var(--text-secondary)]">stack</span>
            <span className="text-[var(--text-muted)]">: [</span>
            <span className="text-[var(--accent)]">&quot;Spring&quot;</span>
            <span className="text-[var(--text-muted)]">, </span>
            <span className="text-[var(--accent)]">&quot;Kotlin&quot;</span>
            <span className="text-[var(--text-muted)]">, </span>
            <span className="text-[var(--accent)]">&quot;Java&quot;</span>
            <span className="text-[var(--text-muted)]">],</span>
          </div>
          <div className="pl-6">
            <span className="text-[var(--text-secondary)]">motto</span>
            <span className="text-[var(--text-muted)]">: </span>
            <span className="text-[var(--accent)]">&quot;망상을 상상으로, 상상을 다시 현상으로&quot;</span>
          </div>
          <div>
            <span className="text-[var(--text-muted)]">{"}"}</span>
            <span className="text-[var(--text-muted)]">;</span>
          </div>
        </div>
      </section>

      <InterviewCTA />

      {/* Recent Posts */}
      {displayPosts.length > 0 ? (
        <section className="animate-fade-in animate-delay-2 mb-16">
          <header className="mb-8">
            <p
              className="code-label mb-3"
              style={{ fontFamily: "var(--font-code)" }}
            >
              {"// recent_posts"}
            </p>
            <div className="flex items-end justify-between">
              <h2
                className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                최근 글
              </h2>
              <Link
                href="/blog"
                className="text-body text-[var(--accent)] transition-opacity hover:opacity-70"
                style={{ fontFamily: "var(--font-body)" }}
              >
                전체 보기 →
              </Link>
            </div>
          </header>

          <div className="grid gap-6">
            {displayPosts.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
        </section>
      ) : (
        <section className="animate-fade-in animate-delay-2 mb-16">
          <p
            className="italic text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            {"// TODO: publish first post"}
          </p>
        </section>
      )}

      {/* Featured Projects */}
      {displayProjects.length > 0 ? (
        <section className="animate-fade-in animate-delay-3">
          <header className="mb-8">
            <p
              className="code-label mb-3"
              style={{ fontFamily: "var(--font-code)" }}
            >
              {"// featured_projects"}
            </p>
            <div className="flex items-end justify-between">
              <h2
                className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                주요 프로젝트
              </h2>
              <Link
                href="/projects"
                className="text-body text-[var(--accent)] transition-opacity hover:opacity-70"
                style={{ fontFamily: "var(--font-body)" }}
              >
                전체 보기 →
              </Link>
            </div>
          </header>

          <div className="grid gap-6">
            {displayProjects.map((project) => (
              <ProjectCard key={project.slug} project={project} />
            ))}
          </div>
        </section>
      ) : (
        <section className="animate-fade-in animate-delay-3">
          <p
            className="italic text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            {"// TODO: launch first project"}
          </p>
        </section>
      )}
    </div>
  );
}
