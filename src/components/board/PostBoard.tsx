import Link from "next/link";
import { CATEGORIES, type Category, type Post } from "@/lib/content";
import { categoryLabel } from "@/components/editor/categories";
import PostCard from "./PostCard";

type Props = {
  posts: Post[];
  heading: string;
  /** 지금 걸러 보는 분류. 없으면 전체(또는 태그 목록) */
  activeCategory?: Category;
  /** 태그 목록처럼 분류 밖의 기준으로 거른 화면이면 false. "전체"에 현재 표시를 하지 않는다 */
  allIsCurrent?: boolean;
  emptyMessage: string;
};

/**
 * 글 목록의 카드 게시판(C9K-398 결정 8). `/blog`, 분류별, 태그별 목록이 함께 쓴다.
 * 분류 칩은 링크다. 분류마다 정적 페이지가 있어 자바스크립트 없이도 걸러진다.
 */
export default function PostBoard({ posts, heading, activeCategory, allIsCurrent = true, emptyMessage }: Props) {
  const filters = [
    { href: "/blog", label: "전체", current: allIsCurrent && !activeCategory },
    ...CATEGORIES.map((category) => ({
      href: `/blog/category/${category}`,
      label: categoryLabel(category),
      current: category === activeCategory,
    })),
  ];

  return (
    <div className="mx-auto w-full max-w-[var(--width-wide)] px-[var(--spacing-page-mobile)] py-10 md:px-[var(--spacing-page)]">
      <header className="mb-8">
        <p className="code-label mb-2">{"// blog"}</p>
        <h1
          className="text-section font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)", wordBreak: "keep-all" }}
        >
          {heading}
        </h1>
        <nav aria-label="분류로 거르기" className="mt-5 flex flex-wrap gap-2">
          {filters.map((filter) => (
            <Link
              key={filter.href}
              href={filter.href}
              className="filter-chip"
              aria-current={filter.current ? "page" : undefined}
            >
              {filter.label}
            </Link>
          ))}
        </nav>
      </header>

      {posts.length === 0 ? (
        <p className="py-24 text-center text-body text-[var(--text-muted)]">{emptyMessage}</p>
      ) : (
        <div className="board-grid">
          {posts.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
      )}
    </div>
  );
}
