"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { listPosts, type PostListItem, type PostState } from "@/lib/adminApi";
import { categoryLabel } from "./categories";
import { STATE_LABELS } from "./transitions";
import ErrorNotice from "./ErrorNotice";

const STATE_TABS: Array<{ key: "all" | PostState; label: string }> = [
  { key: "all", label: "전체" },
  { key: "draft", label: STATE_LABELS.draft },
  { key: "review", label: STATE_LABELS.review },
  { key: "published", label: STATE_LABELS.published },
  { key: "archived", label: STATE_LABELS.archived },
];

function formatUpdatedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function PostListView() {
  const router = useRouter();
  const [posts, setPosts] = useState<PostListItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | PostState>("all");

  useEffect(() => {
    let cancelled = false;
    listPosts()
      .then((result) => {
        if (!cancelled) setPosts(result);
      })
      .catch((e) => {
        if (!cancelled) setError(e);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!posts) return [];
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (stateFilter !== "all" && post.state !== stateFilter) return false;
      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.slug.toLowerCase().includes(q) ||
        categoryLabel(post.category).toLowerCase().includes(q)
      );
    });
  }, [posts, query, stateFilter]);

  if (error) return <ErrorNotice error={error} />;

  return (
    <div className="mx-auto flex w-full max-w-[var(--width-wide)] flex-col gap-5 px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="code-label mb-1">{"// write"}</p>
          <h1
            className="text-post font-bold"
            style={{ fontFamily: "var(--font-heading)", color: "var(--text-primary)" }}
          >
            글 목록
          </h1>
        </div>
        <button
          type="button"
          onClick={() => router.push("/write?new=1")}
          className="rounded-[var(--radius-sm)] px-4 py-2 text-code font-bold"
          style={{ background: "var(--accent)", color: "var(--bg-surface)", fontFamily: "var(--font-code)" }}
        >
          + 새 글
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="제목, slug, 분야로 검색"
          className="w-full rounded-[var(--radius-sm)] border px-3 py-2 text-body sm:max-w-xs"
          style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
        />
        <div className="flex flex-wrap gap-1.5">
          {STATE_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStateFilter(tab.key)}
              className="rounded-[var(--radius-pill)] px-3 py-1 text-meta"
              style={
                stateFilter === tab.key
                  ? { background: "var(--accent)", color: "var(--bg-surface)" }
                  : { background: "var(--bg-subtle)", color: "var(--text-secondary)" }
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {posts === null ? (
        <p style={{ color: "var(--text-secondary)" }}>불러오는 중…</p>
      ) : filtered.length === 0 ? (
        <p style={{ color: "var(--text-secondary)" }}>
          {posts.length === 0 ? "아직 글이 없습니다. 새 글을 작성해 보세요." : "조건에 맞는 글이 없습니다."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filtered.map((post) => (
            <li key={post.slug}>
              <button
                type="button"
                onClick={() => router.push(`/write?slug=${encodeURIComponent(post.slug)}`)}
                className="flex w-full flex-col gap-1 rounded-[var(--radius-md)] border p-4 text-left transition-colors sm:flex-row sm:items-center sm:justify-between"
                style={{ borderColor: "var(--border)", background: "var(--bg-surface)" }}
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded-[var(--radius-sm)] px-1.5 py-0.5 text-meta"
                      style={{ background: "var(--bg-subtle)", color: "var(--accent)" }}
                    >
                      {STATE_LABELS[post.state]}
                    </span>
                    {post.eventsBroken && (
                      <span className="text-meta" style={{ color: "var(--accent)" }} title="이벤트 기록을 읽을 수 없습니다">
                        기록 깨짐
                      </span>
                    )}
                    {post.stateMismatch && (
                      <span className="text-meta" style={{ color: "var(--accent)" }} title="이벤트 기록과 frontmatter status 가 다릅니다">
                        기록 어긋남
                      </span>
                    )}
                    <span className="text-meta" style={{ color: "var(--text-muted)" }}>
                      {categoryLabel(post.category)}
                    </span>
                  </div>
                  <span
                    className="truncate text-body font-bold"
                    style={{ fontFamily: "var(--font-heading)", color: "var(--text-primary)" }}
                  >
                    {post.title || "(제목 없음)"}
                  </span>
                  <span className="text-meta" style={{ color: "var(--text-muted)" }}>
                    {post.slug}
                  </span>
                </div>
                <span className="shrink-0 text-meta" style={{ color: "var(--text-secondary)" }}>
                  {formatUpdatedAt(post.updatedAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
