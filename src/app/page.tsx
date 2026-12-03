import type { Metadata } from "next";
import Link from "next/link";
import { getAllPosts, getAllProjects } from "@/lib/content";
import { highlightPosts, landingProjects } from "@/lib/landing";
import { withComposedScene } from "@/lib/landing/spec";
import { createMetadata } from "@/lib/metadata";
import { CONTACTS, INTRO, MOTTO, POSTS_SECTION, ROLE, STACK } from "@/lib/profile";
import CardRow from "@/components/board/CardRow";
import PostCard from "@/components/board/PostCard";
import InviteNotice from "@/components/home/InviteNotice";
import LandingStory from "@/components/landing/LandingStory";
import { SCENES } from "@/components/landing/scenes";
import ScrollCue from "@/components/landing/ScrollCue";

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
 * 표어와 소개 뒤로 프로젝트 장면(LandingStory)이 이어지고 끝에 글 하이라이트가 온다. 장면의
 * 순서와 노출은 프로젝트 파일의 landingOrder 와 showOnLanding 이 정한다. 장면의 내용은 정적 HTML 에
 * 모두 있어서, JS 가 없거나 움직임을 줄이는 설정에서도 펼쳐진 모습으로 읽힌다.
 *
 * 비어 있는 구획은 그리지 않는다. 발행된 글이 없으면 글 구획이 없고, 자기소개를 아직 쓰지
 * 않았으면 그 문단도 없다. 문구는 src/lib/profile.ts 에서만 온다.
 */
export default function HomePage() {
  const projects = landingProjects(getAllProjects());
  const posts = highlightPosts(getAllPosts());
  // 장면 카드가 글로 연결될 수 있는지 판단할 때 쓴다. 발행된 글의 slug 만 클라이언트로 간다
  const publishedPostSlugs = getAllPosts().map((post) => post.slug);
  // 장면 문구(scene)는 구성(SCENES)이 있는 프로젝트에만 넘긴다. 구성 없는 프로젝트는 기본 장면이라 문구를
  // 그리지 않는데, 넘기면 페이지 데이터에 그대로 실린다(C9K-447). out/ 검사는 scripts/scene-leak.mjs
  const storyProjects = projects.map(({ slug, title, summary, techStack, permalink, startDate, endDate, scene }) =>
    withComposedScene({ slug, title, summary, techStack, permalink, startDate, endDate, scene }, SCENES),
  );

  return (
    <>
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

        {projects.length > 0 && <ScrollCue targetId={`scene-${projects[0].slug}`} label="프로젝트" />}
      </header>

    </div>

      <LandingStory projects={storyProjects} publishedPostSlugs={publishedPostSlugs} />

    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] md:px-[var(--spacing-page)]">
      {projects.length > 0 && (
        <div className="flex justify-center pb-16 pt-4">
          <Link href="/projects" className="filter-chip">
            프로젝트 모두 보기 →
          </Link>
        </div>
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
    </>
  );
}
