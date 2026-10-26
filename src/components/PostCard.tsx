import Link from "next/link";
import type { Post } from "@/lib/content";

interface PostCardProps {
  post: Post;
}

export default function PostCard({ post }: PostCardProps) {
  const formatDate = (date: string) => {
    const d = new Date(date);
    return `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, "0")}. ${String(d.getDate()).padStart(2, "0")}`;
  };

  return (
    <Link
      href={post.permalink}
      className="group block rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-lg"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <time
          className="text-meta text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-code)" }}
          dateTime={post.publishedAt}
        >
          {formatDate(post.publishedAt)}
        </time>
        <span className="text-meta text-[var(--text-muted)]">·</span>
        <span className="text-meta text-[var(--text-muted)]" style={{ fontFamily: "var(--font-code)" }}>
          {post.readingTime}분 읽기
        </span>
        <span
          className="rounded-sm border border-[var(--accent)] px-2 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--accent)]"
          style={{ fontFamily: "var(--font-code)" }}
        >
          {post.category}
        </span>
        {post.project && (
          <span
            className="rounded-sm bg-[var(--bg-subtle)] px-2 py-0.5 text-meta text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            {post.project}
          </span>
        )}
        {post.status !== "published" && (
          <span
            className="rounded-sm border border-[var(--text-muted)] px-2 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            초안
          </span>
        )}
      </div>

      <h2
        className="mb-2 text-post font-bold leading-tight text-[var(--text-primary)] group-hover:text-[var(--accent)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {post.title}
      </h2>

      <p
        className="mb-4 line-clamp-2 text-body leading-normal text-[var(--text-secondary)]"
        style={{ fontFamily: "var(--font-body)" }}
      >
        {post.summary}
      </p>

      {post.tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <span
              key={tag}
              className="text-meta text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-code)" }}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
    </Link>
  );
}
