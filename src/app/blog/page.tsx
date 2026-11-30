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
    <>
      {/* 목록 화면 자체에는 제목이 없어 스크린리더용 제목만 둔다(보이는 탭 행이 제목 역할).
          Suspense 바깥(서버 컴포넌트)에 두어야 정적 HTML 에 실린다 — 안쪽에 두면
          useSearchParams 때문에 경계 전체가 클라이언트에서만 그려져 h1 이 빠진다.
          항목 제목이 폰에서는 h3 이라 h1 바로 아래에 h2 를 끼워 단계를 건너뛰지 않게 한다. */}
      <h1 className="sr-only">블로그 글</h1>
      <h2 className="sr-only">목록</h2>
      {/* BlogListClient가 ?view= 를 useSearchParams로 읽는다 — 정적 export에서
          Suspense 경계가 없으면 페이지 전체가 빌드 실패한다 (frontend.md/today 패턴) */}
      <Suspense fallback={null}>
        <BlogListClient posts={posts} projects={projects} />
      </Suspense>
    </>
  );
}
