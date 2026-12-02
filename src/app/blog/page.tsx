import type { Metadata } from "next";
import { getAllPosts } from "@/lib/content";
import { createMetadata } from "@/lib/metadata";
import PostBoard from "@/components/board/PostBoard";

export const metadata: Metadata = createMetadata({
  title: "blog",
  description: "Spring, Kotlin, Java, Infra, Algorithm, Retro 관련 기술 글",
  path: "/blog",
});

export default function BlogPage() {
  return <PostBoard posts={getAllPosts()} heading="글" emptyMessage="아직 작성된 글이 없습니다." />;
}
