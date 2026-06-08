import {
  getAllPosts,
  getPostsByCategory,
  CATEGORIES,
  type Category,
} from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import BlogListClient from "@/components/BlogListClient";

/**
 * 블로그 목록 페이지 — 컴팩트 리스트 + 사이드바 필터
 *
 * - 데스크탑: 좌측 사이드바(220px, sticky) + 메인 컨텐츠
 * - 모바일: 사이드바 collapse, 카테고리는 horizontal scroll chips
 * - 리스트 아이템: Hacker News/lobste.rs 밀도
 */
export default function BlogPage() {
  const allPosts = getAllPosts();

  // 카테고리별 포스트 개수
  const categoryCounts = CATEGORIES.reduce(
    (acc, cat) => {
      acc[cat] = getPostsByCategory(cat).length;
      return acc;
    },
    {} as Record<Category, number>,
  );

  return (
    <BlogListClient
      initialPosts={allPosts}
      categoryCounts={categoryCounts}
      totalCount={allPosts.length}
    />
  );
}

// Metadata (Server Component에서만 허용)
export const metadata = createMetadata({
  title: "Blog",
  description: "Spring, Kotlin, Java, Infra, Algorithm, Retro 관련 기술 글",
  path: "/blog",
});
