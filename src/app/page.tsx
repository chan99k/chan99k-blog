import type { Metadata } from "next";
import Link from "next/link";
import { getAllPosts, getAllProjects } from "@/lib/content";
import { highlightPosts, landingProjects } from "@/lib/landing";
import { createMetadata } from "@/lib/metadata";
import { CONTACTS, INTRO, MOTTO, POSTS_SECTION, ROLE, STACK } from "@/lib/profile";
import CardRow from "@/components/board/CardRow";
import PostCard from "@/components/board/PostCard";
import ProjectCard from "@/components/board/ProjectCard";
import InviteNotice from "@/components/home/InviteNotice";

export const metadata: Metadata = createMetadata({
  title: "chan99k's",
  // `/about-me` 의 설명이었다. 그 페이지가 첫 화면으로 합쳐지면서 함께 옮겨 왔다
  description:
    "Spring과 Kotlin을 중심으로 신뢰성 있는 백엔드 시스템을 설계하고 기록하는 개발자 chan99k 소개",
  path: "/",
});

const SECTION_TITLE =
  "text-section font-bold leading-tight tracking-title text-[var(--text-primary)]";

/**
 * 첫 화면. 포트폴리오 본체다(ADR-045 결정 1). `/about-me` 가 여기로 합쳐졌다.
 *
 * 표어와 소개, 프로젝트, 글 하이라이트를 정적인 모습으로 세로로 놓는다. 스크롤에 묶인 장면과
 * 실은 다른 조각의 일이다. 움직임에 기대는 내용이 없어, 움직임을 줄이는 설정에서도 모두 보인다.
 *
 * 비어 있는 구획은 그리지 않는다. 발행된 글이 없으면 글 구획이 없고, 자기소개를 아직 쓰지
 * 않았으면 그 문단도 없다. 문구는 src/lib/profile.ts 에서만 온다.
 */
export default function HomePage() {
  const projects = landingProjects(getAllProjects());
  const posts = highlightPosts(getAllPosts());

  return (
    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] md:px-[var(--spacing-page)]">
      <div className="mx-auto max-w-[var(--width-narrow)] pt-8 empty:hidden">
        <InviteNotice />
      </div>

      <header className="landing-hero animate-fade-in">
        <p className="code-label mb-6">{"// chan99k"}</p>
        <h1 className="landing-motto">
          {MOTTO.map((line, i) => (
            <span key={i} className="landing-motto-line">
              {line.map((piece, j) => (
                <span key={j} data-tone={piece.tone}>
                  {piece.text}
                  {/* 조사 뒤에서 띄어 쓴다. 읽어 주는 기기와 복사한 글자가 "망상에서 상상으로"가 된다 */}
                  {piece.tone === "particle" && j < line.length - 1 ? " " : ""}
                </span>
              ))}
            </span>
          ))}
        </h1>

        {INTRO.length > 0 && (
          <div className="landing-intro">
            {INTRO.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        )}

        <ul className="mt-8 flex flex-wrap items-center justify-center gap-2" aria-label="역할과 기술">
          {[ROLE, ...STACK].map((item) => (
            <li key={item} className="landing-tag">
              {item}
            </li>
          ))}
        </ul>

        {CONTACTS.length > 0 && (
          <ul className="mt-5 flex flex-wrap items-center justify-center gap-2" aria-label="연락처">
            {CONTACTS.map((contact) => (
              <li key={contact.href}>
                <a
                  href={contact.href}
                  className="filter-chip"
                  {...(contact.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {contact.label}
                </a>
              </li>
            ))}
          </ul>
        )}
      </header>

      {projects.length > 0 && (
        <section aria-labelledby="landing-projects" className="animate-fade-in animate-delay-1 pb-20">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="landing-projects" className={SECTION_TITLE} style={{ fontFamily: "var(--font-heading)" }}>
              프로젝트
            </h2>
            <Link href="/projects" className="filter-chip">
              프로젝트 모두 보기 →
            </Link>
          </div>
          <div className="board-grid">
            {projects.map((project) => (
              <ProjectCard key={project.slug} project={project} as="h3" />
            ))}
          </div>
        </section>
      )}

      {posts.length > 0 && (
        <section aria-labelledby="landing-posts" className="animate-fade-in animate-delay-2 pb-20">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="landing-posts" className={SECTION_TITLE} style={{ fontFamily: "var(--font-heading)" }}>
                {POSTS_SECTION.title}
              </h2>
              <p className="mt-2 text-body text-[var(--text-secondary)]" style={{ wordBreak: "keep-all" }}>
                {POSTS_SECTION.lead}
              </p>
            </div>
            <Link href="/blog" className="filter-chip">
              글 모두 보기 →
            </Link>
          </div>
          <CardRow label="글 하이라이트">
            {posts.map((post) => (
              <PostCard key={post.slug} post={post} as="h3" />
            ))}
          </CardRow>
        </section>
      )}
    </div>
  );
}
