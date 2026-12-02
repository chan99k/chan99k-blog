"use client";

import { useState } from "react";
import Link from "next/link";
import type { PanelView } from "@/lib/routeInfo";
import TableOfContents from "@/components/TableOfContents";
import { CATEGORIES, categoryLabel } from "@/components/editor/categories";
import { useShellIndex, type ShellIndex, type ShellPost } from "./useShellIndex";
import { useShellPathname } from "./useShellPathname";

/** 화면마다 패널의 탭이 다르다(C9K-398 결정 6). 첫 탭이 그 화면의 기본이다 */
const TABS: Record<PanelView["kind"], readonly string[]> = {
  blog: ["분류", "프로젝트별"],
  post: ["목차", "관련 글"],
  projects: ["프로젝트"],
  project: ["목차", "이 프로젝트의 글"],
};

type BodyProps = { index: ShellIndex; onNavigate?: () => void };

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-2 py-1 text-[13px] text-[var(--text-muted)]">{children}</p>;
}

function PostLinks({ posts, onNavigate }: { posts: ShellPost[]; onNavigate?: () => void }) {
  const pathname = useShellPathname();
  return (
    <ul className="space-y-1">
      {posts.map((post) => (
        <li key={post.slug}>
          <Link
            href={post.permalink}
            onClick={onNavigate}
            className="shell-panel-link"
            aria-current={pathname === post.permalink ? "page" : undefined}
          >
            <span>{post.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryList({ index, onNavigate }: BodyProps) {
  const pathname = useShellPathname();
  const entries = [
    { href: "/blog", label: "전체", count: index.posts.length },
    ...CATEGORIES.map((category) => ({
      href: `/blog/category/${category}`,
      label: categoryLabel(category),
      count: index.posts.filter((post) => post.category === category).length,
    })),
  ];
  return (
    <ul className="space-y-1">
      {entries.map((entry) => (
        <li key={entry.href}>
          <Link
            href={entry.href}
            onClick={onNavigate}
            className="shell-panel-link"
            aria-current={pathname === entry.href ? "page" : undefined}
          >
            <span>{entry.label}</span>
            <span className="text-meta text-[var(--text-muted)]">{entry.count}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProjectList({ index, onNavigate }: BodyProps) {
  const pathname = useShellPathname();
  if (index.projects.length === 0) return <Empty>아직 없음</Empty>;
  return (
    <ul className="space-y-1">
      {index.projects.map((project) => (
        <li key={project.slug}>
          <Link
            href={project.permalink}
            onClick={onNavigate}
            className="shell-panel-link"
            aria-current={pathname === project.permalink ? "page" : undefined}
          >
            <span>{project.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function PostsByProject({ index, onNavigate }: BodyProps) {
  if (index.projects.length === 0) return <Empty>아직 없음</Empty>;
  return (
    <div className="space-y-4">
      {index.projects.map((project) => {
        const posts = index.posts.filter((post) => post.project === project.slug);
        return (
          <section key={project.slug}>
            <Link href={project.permalink} onClick={onNavigate} className="shell-panel-link font-bold">
              <span>{project.title}</span>
            </Link>
            {posts.length > 0 && (
              <div className="ml-2 border-l border-[var(--border-subtle)] pl-1">
                <PostLinks posts={posts} onNavigate={onNavigate} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function RelatedPosts({ index, slug, onNavigate }: BodyProps & { slug: string }) {
  const post = index.posts.find((candidate) => candidate.slug === slug);
  if (!post) return null;
  const sameProject = post.project
    ? index.posts.filter((candidate) => candidate.project === post.project && candidate.slug !== slug)
    : [];
  const sameCategory = index.posts
    .filter((candidate) => candidate.category === post.category && candidate.slug !== slug)
    .filter((candidate) => !sameProject.includes(candidate))
    .slice(0, 5);
  if (sameProject.length === 0 && sameCategory.length === 0) return <Empty>아직 없음</Empty>;
  return (
    <div className="space-y-4">
      {sameProject.length > 0 && (
        <section>
          <span className="shell-section-label">{"// 같은 프로젝트"}</span>
          <PostLinks posts={sameProject} onNavigate={onNavigate} />
        </section>
      )}
      {sameCategory.length > 0 && (
        <section>
          <span className="shell-section-label">{`// ${categoryLabel(post.category)}`}</span>
          <PostLinks posts={sameCategory} onNavigate={onNavigate} />
        </section>
      )}
    </div>
  );
}

function Body({ view, tab, index, onNavigate }: BodyProps & { view: PanelView; tab: number }) {
  switch (view.kind) {
    case "blog":
      return tab === 0 ? (
        <CategoryList index={index} onNavigate={onNavigate} />
      ) : (
        <PostsByProject index={index} onNavigate={onNavigate} />
      );
    case "projects":
      return <ProjectList index={index} onNavigate={onNavigate} />;
    case "post": {
      if (tab === 1) return <RelatedPosts index={index} slug={view.slug} onNavigate={onNavigate} />;
      const toc = index.posts.find((post) => post.slug === view.slug)?.toc ?? [];
      return toc.length > 0 ? <TableOfContents toc={toc} onNavigate={onNavigate} /> : <Empty>목차 없음</Empty>;
    }
    case "project": {
      if (tab === 1) {
        const posts = index.posts.filter((post) => post.project === view.slug);
        return posts.length > 0 ? <PostLinks posts={posts} onNavigate={onNavigate} /> : <Empty>아직 없음</Empty>;
      }
      const toc = index.projects.find((project) => project.slug === view.slug)?.toc ?? [];
      return toc.length > 0 ? <TableOfContents toc={toc} onNavigate={onNavigate} /> : <Empty>목차 없음</Empty>;
    }
  }
}

/**
 * 메뉴 패널의 내용. 데스크톱의 패널과 폰의 메뉴 시트가 같은 것을 쓴다.
 *
 * 탭 선택은 이 컴포넌트의 상태다. 호출부가 화면마다 key 를 바꿔 주면 화면이 바뀔 때
 * 첫 탭으로 돌아간다(C9K-407 결정 10).
 *
 * 데이터는 useShellIndex(빌드 때 발행된 것만 거른 JSON)에서 온다. 클라이언트 컴포넌트가
 * `@/lib/content` 를 직접 import 하면 draft 원본이 번들에 박힌다.
 */
export function PanelContent({ view, onNavigate }: { view: PanelView; onNavigate?: () => void }) {
  const [tab, setTab] = useState(0);
  const index = useShellIndex();
  const tabs = TABS[view.kind];

  return (
    <div>
      {tabs.length > 1 ? (
        <div role="tablist" aria-label="메뉴 패널 보기" className="mb-3 flex gap-1">
          {tabs.map((label, i) => (
            <button
              key={label}
              type="button"
              role="tab"
              id={`shell-panel-tab-${i}`}
              aria-selected={tab === i}
              aria-controls="shell-panel-body"
              className="shell-panel-tab"
              onClick={() => setTab(i)}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <span className="shell-section-label">{`// ${tabs[0]}`}</span>
      )}
      <div
        id="shell-panel-body"
        role={tabs.length > 1 ? "tabpanel" : undefined}
        aria-labelledby={tabs.length > 1 ? `shell-panel-tab-${tab}` : undefined}
      >
        {index && <Body view={view} tab={tab} index={index} onNavigate={onNavigate} />}
      </div>
    </div>
  );
}

export type PanelMode = "docked" | "overlay" | "hidden";

type Props = {
  view: PanelView;
  mode: PanelMode;
  onCollapse: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  panelRef: React.RefObject<HTMLElement | null>;
};

/**
 * 왼쪽 메뉴 패널(md 이상).
 *
 * - docked: 본문을 옆으로 밀고 자리를 차지한다(창이 넓을 때)
 * - overlay: 본문 위에 겹쳐 뜬다(창이 좁을 때, 또는 접힌 채 레일 버튼에 마우스를 올렸을 때)
 * - hidden: 접힘. 내용은 지우지 않고 감추기만 해서, 다시 펼 때 탭과 스크롤이 그대로다
 */
export default function MenuPanel({ view, mode, onCollapse, onMouseEnter, onMouseLeave, panelRef }: Props) {
  const pathname = useShellPathname();
  return (
    <aside
      ref={panelRef}
      id="shell-panel"
      aria-label="메뉴 패널"
      className="shell-panel"
      data-mode={mode}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="shell-panel-scroll">
        <PanelContent key={pathname} view={view} />
      </div>
      {/* 패널 오른쪽 가장자리에 마우스를 올리면 나타나는 세로 손잡이(C9K-407 결정 1) */}
      <button type="button" className="shell-panel-edge" aria-label="메뉴 패널 접기" onClick={onCollapse} />
    </aside>
  );
}
