"use client";

import { useState } from "react";
import { CATEGORIES, type Category, type Post } from "@/lib/content";
import PostCard from "@/components/PostCard";

interface BlogListProps {
  posts: Post[];
}

export default function BlogList({ posts }: BlogListProps) {
  const [selectedCategory, setSelectedCategory] = useState<Category | "all">("all");

  const filteredPosts = selectedCategory === "all"
    ? posts
    : posts.filter((post) => post.category === selectedCategory);

  return (
    <>
      <nav
        className="border-b border-[var(--border-subtle)] py-6"
        aria-label="Category filter"
      >
        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => setSelectedCategory("all")}
            className={`rounded-sm border px-4 py-2 text-nav transition-colors ${
              selectedCategory === "all"
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            }`}
            style={{ fontFamily: "var(--font-heading)" }}
            aria-current={selectedCategory === "all" ? "page" : undefined}
          >
            All
          </button>
          {CATEGORIES.map((category) => (
            <button
              key={category}
              onClick={() => setSelectedCategory(category)}
              className={`rounded-sm border px-4 py-2 text-nav transition-colors ${
                selectedCategory === category
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              }`}
              style={{ fontFamily: "var(--font-heading)" }}
              aria-current={selectedCategory === category ? "page" : undefined}
            >
              {category}
            </button>
          ))}
        </div>
      </nav>

      <section className="py-10">
        {filteredPosts.length === 0 ? (
          <p
            className="text-center text-body text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            아직 작성된 글이 없습니다.
          </p>
        ) : (
          <div className="flex flex-col gap-6">
            {filteredPosts.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
