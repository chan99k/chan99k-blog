import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CATEGORIES, getPostsByCategory, type Category } from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import PostBoard from "@/components/board/PostBoard";
import { categoryLabel } from "@/components/editor/categories";

type PageProps = {
  params: Promise<{ category: string }>;
};

// 카테고리는 콘텐츠와 무관하게 고정 6종이라 항상 비어 있지 않다 (frontend.md 가드)
export async function generateStaticParams() {
  return CATEGORIES.map((category) => ({ category }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { category } = await params;
  if (!CATEGORIES.includes(category as Category)) {
    return createMetadata({ title: "blog", description: "", path: "/blog" });
  }
  const label = categoryLabel(category);
  return createMetadata({
    title: `${label} 글`,
    description: `${label} 관련 기술 글 모아보기`,
    path: `/blog/category/${category}`,
  });
}

export default async function BlogCategoryPage({ params }: PageProps) {
  const { category } = await params;
  if (!CATEGORIES.includes(category as Category)) {
    notFound();
  }

  const posts = getPostsByCategory(category as Category);
  const label = categoryLabel(category);

  return (
    <PostBoard
      posts={posts}
      heading={`${label} 글`}
      activeCategory={category as Category}
      emptyMessage={`아직 ${label} 카테고리에 작성된 글이 없습니다.`}
    />
  );
}
