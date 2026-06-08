import type { Metadata } from "next";
import Link from "next/link";
import { createMetadata } from "@/lib/metadata";

export const metadata: Metadata = createMetadata({
  title: "404 — 페이지를 찾을 수 없습니다",
  description: "요청하신 페이지를 찾을 수 없습니다",
  path: "/404",
});

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-[var(--width-content)] flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-16 md:px-[var(--spacing-page)]">
      <p
        className="mb-6 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {"// 404"}
      </p>

      <h1
        className="mb-4 text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        페이지를 찾을 수 없습니다
      </h1>

      <p
        className="mb-12 text-center text-body leading-relaxed text-[var(--text-secondary)]"
        style={{ fontFamily: "var(--font-body)" }}
      >
        요청하신 페이지가 존재하지 않거나 이동되었습니다.
      </p>

      <Link
        href="/"
        className="mb-6 inline-block rounded-sm border border-[var(--border)] px-8 py-3 text-nav text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        back to home
      </Link>

      <div className="flex gap-4 text-meta text-[var(--text-muted)]">
        <Link
          href="/blog"
          className="transition-colors hover:text-[var(--accent)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          blog
        </Link>
        <span>·</span>
        <Link
          href="/projects"
          className="transition-colors hover:text-[var(--accent)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          projects
        </Link>
      </div>
    </div>
  );
}
