import type { Metadata } from "next";
import { Suspense } from "react";
import { getAllPosts, getAllProjects } from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import BlogListClient from "@/components/BlogListClient";

export const metadata: Metadata = createMetadata({
  title: "blog",
  description: "Spring, Kotlin, Java, Infra, Algorithm, Retro 관련 기술 글",
  path: "/blog",
});

export default function BlogPage() {
  const posts = getAllPosts();
  const projects = getAllProjects();

  return (
    // BlogListClient가 ?view= 를 useSearchParams로 읽는다 — 정적 export에서
    // Suspense 경계가 없으면 페이지 전체가 빌드 실패한다 (frontend.md/today 패턴)
    <Suspense fallback={null}>
      <BlogListClient posts={posts} projects={projects} />
    </Suspense>
  );
}
