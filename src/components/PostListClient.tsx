import type { Post } from "@/lib/content";
import PostCard from "./PostCard";
import PostListItem from "./PostListItem";

type PostListClientProps = {
  posts: Post[];
  heading: string;
  emptyMessage: string;
};

/**
 * 카테고리/태그 목록 페이지 공용 렌더러.
 *
 * 넓은 화면: 카드 그리드 / 좁은 화면: 컴팩트 리스트. 상호작용이 없어서
 * "use client"가 필요 없다 — 서버 컴포넌트로 둔다(frontend.md 기본 원칙).
 */
export default function PostListClient({ posts, heading, emptyMessage }: PostListClientProps) {
  return (
    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <header className="mb-8">
        <p className="code-label mb-2">{"// blog"}</p>
        <div className="flex items-baseline gap-3">
          <h1
            className="text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {heading}
          </h1>
          <span
            className="text-body text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            ({posts.length})
          </span>
        </div>
      </header>

      {posts.length === 0 ? (
        <div className="py-24 text-center text-body text-[var(--text-muted)]">{emptyMessage}</div>
      ) : (
        <>
          {/* 넓은 화면: 카드 그리드 */}
          <div className="hidden gap-6 md:grid md:grid-cols-2 lg:grid-cols-3">
            {posts.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
          {/* 좁은 화면: 컴팩트 리스트 */}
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
