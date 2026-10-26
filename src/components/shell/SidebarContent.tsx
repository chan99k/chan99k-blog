"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShellIndex } from "./useShellIndex";

/**
 * 카테고리 목록을 `@/lib/content`에서 가져오지 않는다 — 이 파일은 클라이언트
 * 컴포넌트이고, 그 모듈을 import하면 draft 포함 원본 .velite 배열이 함께
 * 번들에 박힌다(useShellIndex.ts 주석 참고). 11개뿐이라 여기 그대로 둔다.
 */
const CATEGORIES = [
  "spring",
  "kotlin",
  "java",
  "architecture",
  "payment",
  "security",
  "infra",
  "frontend",
  "cs",
  "algorithm",
  "retro",
] as const;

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
 * 좌측 사이드바의 실제 내용 — 데스크탑 고정 패널과 모바일 드로어가 같은
 * 컴포넌트를 쓴다(내용이 둘 다 같아야 하므로).
 *
 * /blog* 경로: 분류(카테고리) + 프로젝트 + 인기 태그
 * /projects* 경로: 프로젝트 목록
 */
export default function SidebarContent({
  variant,
  onNavigate,
}: {
  variant: "blog" | "projects";
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const index = useShellIndex();
  const posts = index?.posts ?? [];
  const projects = index?.projects ?? [];

  if (variant === "projects") {
    return (
      <div>
        <SectionLabel>{"// 프로젝트"}</SectionLabel>
        <ul className="space-y-1">
          {projects.map((project) => {
            const active = pathname === project.permalink;
            return (
              <li key={project.slug}>
                <Link
                  href={project.permalink}
                  onClick={onNavigate}
                  className={`shell-sidebar-link ${active ? "is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="truncate">{project.title}</span>
                </Link>
              </li>
            );
          })}
          {projects.length === 0 && (
            <li className="px-2 text-meta text-[var(--text-muted)]">
              {index === null ? "불러오는 중…" : "아직 없음"}
            </li>
          )}
        </ul>
      </div>
    );
  }

  const categoryEntries = CATEGORIES.map((cat) => ({
    cat,
    label: CATEGORY_LABELS[cat] ?? cat,
    count: posts.filter((p) => p.category === cat).length,
  }));

  const tagCounts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const popularTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  return (
    <div>
      <SectionLabel>{"// 분류"}</SectionLabel>
      <ul className="space-y-1">
        <li>
          <Link
            href="/blog"
            onClick={onNavigate}
            className={`shell-sidebar-link ${pathname === "/blog" ? "is-active" : ""}`}
            aria-current={pathname === "/blog" ? "page" : undefined}
          >
            <span>전체</span>
          </Link>
        </li>
        {categoryEntries.map(({ cat, label, count }) => {
          const href = `/blog/category/${cat}`;
          const active = pathname === href;
          return (
            <li key={cat}>
              <Link
                href={href}
                onClick={onNavigate}
                className={`shell-sidebar-link ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span>{label}</span>
                <span className="text-meta text-[var(--text-muted)]">{count}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      {projects.length > 0 && (
        <>
          <SectionLabel>{"// 프로젝트"}</SectionLabel>
          <ul className="space-y-1">
            {projects.map((project) => (
              <li key={project.slug}>
                <Link
                  href={project.permalink}
                  onClick={onNavigate}
                  className="shell-sidebar-link"
                >
                  <span className="truncate">{project.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {popularTags.length > 0 && (
        <>
          <SectionLabel>{"// 인기 태그"}</SectionLabel>
          <div className="flex flex-wrap gap-2 px-1">
            {popularTags.map(([tag, count]) => {
              const href = `/blog/tag/${encodeURIComponent(tag)}`;
              const active = pathname === href;
              return (
                <Link
                  key={tag}
                  href={href}
                  onClick={onNavigate}
                  className="rounded-[var(--radius-sm)] px-2 py-1 text-meta transition-colors"
                  style={{
                    fontFamily: "var(--font-code)",
                    background: active ? "var(--accent)" : "var(--bg-subtle)",
                    color: active ? "var(--bg-surface)" : "var(--text-secondary)",
                  }}
                >
                  #{tag} <span className="text-[var(--text-muted)]">{count}</span>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
