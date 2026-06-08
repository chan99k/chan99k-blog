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

export const metadata: Metadata = createMetadata({
  title: "chan99k's",
  description:
    "Java/Spring 백엔드 개발자 chan99k의 기술 블로그 — 학습 기록과 피드백 루프",
  path: "/",
});

export default function HomePage() {
  const featuredPosts = getFeaturedPosts();
  const displayPosts =
    featuredPosts.length > 0 ? featuredPosts : getAllPosts().slice(0, 2);

  const featuredProjects = getFeaturedProjects();
  const displayProjects =
    featuredProjects.length > 0
      ? featuredProjects
      : getAllProjects().slice(0, 2);

  return (
    <div className="mx-auto max-w-[var(--width-content)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)] md:py-16">
      {/* Hero */}
      <section className="animate-fade-in border-b border-[var(--border-subtle)] pb-16">
        <h1
          className="mb-4 text-hero font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          chan99k
        </h1>
        <p
          className="mb-6 text-post text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          백엔드 개발자
        </p>
        <p
          className="text-body italic leading-relaxed text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          망상을 상상으로, 상상을 다시 현상으로
        </p>
      </section>

      {/* About Blurb */}
      <section className="animate-fade-in animate-delay-1 border-b border-[var(--border-subtle)] py-16">
        <div className="mb-8 max-w-[600px] space-y-6">
          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Backend
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              Java/Spring 기반 백엔드 개발자입니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              [placeholder]
            </p>
          </div>

          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Programmatic
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              비결정적인 결과보다 결정적인 결과를 지향합니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              AI로 만든 상상을 결정적인 현상으로 바꾸는 것이 프로그래머가
              앞으로 가져야 할 역할이라 생각합니다.
            </p>
          </div>

          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Continuous
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              학습 기록을 남기고, 그를 바탕으로 피드백 루프를 만들어갑니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              [placeholder]
            </p>
          </div>
        </div>

      </section>

      {/* Recent Posts */}
      {displayPosts.length > 0 && (
        <section className="animate-fade-in animate-delay-2 border-b border-[var(--border-subtle)] py-16">
          <header className="mb-8">
            <p
              className="mb-3 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {"// recent posts"}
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
      )}

      {/* Featured Projects */}
      {displayProjects.length > 0 && (
        <section className="animate-fade-in animate-delay-3 py-16">
          <header className="mb-8">
            <p
              className="mb-3 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {"// featured projects"}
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
      )}
    </div>
  );
}
