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
      className="group flex h-full flex-col rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-lg"
    >
      {/* 상단: 카테고리 + 초안 배지만 — 날짜·읽기시간은 하단 푸터로 내려 한 줄에 몰린 혼잡을 줄인다 */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span
          className="rounded-sm border border-[var(--accent)] px-2 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--accent)]"
          style={{ fontFamily: "var(--font-label)" }}
        >
          {post.category}
        </span>
        {post.project && (
          <span
            className="rounded-sm bg-[var(--bg-subtle)] px-2 py-0.5 text-meta text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {post.project}
          </span>
        )}
        {post.status !== "published" && (
          <span
            className="rounded-sm border border-[var(--text-muted)] px-2 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-label)" }}
          >
            초안
          </span>
        )}
      </div>

      {/* 제목이 2줄을 넘으면 요약을 빼고 제목을 끝까지 보인다. 높이를 "제목 2줄 + 간격 +
          요약 3줄"로 고정한 세로 flex에 wrap을 걸면, 다 들어가지 않는 요약은 다음 열로
          밀려나고 그 열은 overflow:hidden에 가려진다 — JS로 재지 않으니 SSG 첫 화면부터
          맞게 그려진다. 1.25와 1.5는 아래 leading-tight, leading-normal의 행간이다. */}
      <div
        className="mb-4 flex flex-col flex-wrap content-start overflow-hidden"
        style={{ height: "calc(var(--text-post) * 1.25 * 2 + 0.5rem + var(--text-body) * 1.5 * 3)" }}
      >
        <h2
          className="mb-2 line-clamp-4 min-h-0 w-full min-w-0 text-post font-bold leading-tight text-[var(--text-primary)] group-hover:text-[var(--accent)]"
          style={{ fontFamily: "var(--font-heading)", wordBreak: "keep-all", overflowWrap: "anywhere", maxHeight: "5em" }}
        >
          {post.title}
        </h2>

        {/* line-clamp(-webkit-box)는 flex 자식일 때 Chromium이 리플로우 뒤 자동 최소
            크기를 콘텐츠 전체 높이로 되돌리는 경우가 있어 클램프가 풀린다 — min-h/min-w-0으로
            그 자동 최소 크기를 0으로 고정하고, maxHeight를 줄 수 x 행간(em)으로 못 박아
            -webkit-box가 어떤 이유로든 틀어져도 요약이 3줄을 넘지 않게 한다. */}
        <p
          className="line-clamp-3 min-h-0 w-full min-w-0 text-body leading-normal text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere", maxHeight: "4.5em" }}
        >
          {post.summary}
        </p>
      </div>

      {/* 카드 바닥에 눌러 붙이는 푸터 — 요약 길이가 들쭉날쭉해도 날짜·읽기시간·태그 줄은
          항상 카드 맨 아래에 정렬된다(margin-top: auto) */}
      <div className="mt-auto flex flex-col gap-2 pt-1">
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-x-2 gap-y-1">
            {post.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="text-meta text-[var(--text-muted)]"
                style={{ fontFamily: "var(--font-body)" }}
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
          <time
            className="text-meta text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-label)" }}
            dateTime={post.publishedAt}
          >
            {formatDate(post.publishedAt)}
          </time>
          <span className="text-meta text-[var(--text-muted)]">·</span>
          <span className="text-meta text-[var(--text-muted)]" style={{ fontFamily: "var(--font-label)" }}>
            {post.readingTime}분 읽기
          </span>
        </div>
      </div>
    </Link>
  );
}
