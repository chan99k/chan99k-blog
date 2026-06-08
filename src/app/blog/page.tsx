import type { Metadata } from "next";
import {
  getAllPosts,
  getPostsByCategory,
  CATEGORIES,
  type Category,
} from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import BlogListClient from "@/components/BlogListClient";

export const metadata: Metadata = createMetadata({
  title: "blog",
  description: "Spring, Kotlin, Java, Infra, Algorithm, Retro 관련 기술 글",
  path: "/blog",
});

export default function BlogPage() {
  const allPosts = getAllPosts();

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
