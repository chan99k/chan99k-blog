import type { Metadata } from "next";
import { createMetadata } from "@/lib/metadata";
import { getAllPosts } from "@/lib/content";
import BlogList from "./BlogList";

export const metadata: Metadata = createMetadata({
  title: "blog",
  description: "Spring, Kotlin, 인프라, 알고리즘 등 백엔드 개발 관련 기술 블로그",
  path: "/blog",
});

export default function BlogPage() {
  const allPosts = getAllPosts();

  return (
    <div className="mx-auto max-w-[var(--width-content)] px-6 py-12 md:px-12 md:py-16">
      <header className="border-b border-[var(--border-subtle)] pb-10">
        <p
          className="mb-4 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {"// blog"}
        </p>
        <h1
          className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          기술 블로그
        </h1>
      </header>

      <BlogList posts={allPosts} />
    </div>
  );
}
