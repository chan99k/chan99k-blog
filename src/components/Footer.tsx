/**
 * Footer — chan99k-blog
 *
 * DESIGN.md Section 6-1 코드 코멘트 스타일 UI 카피 적용
 * JetBrains Mono 레이블, 860px max-width, 반응형 패딩
 */

export default function Footer() {
  return (
    <footer className="mt-auto w-full border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mx-auto max-w-[860px] px-6 py-6 md:px-12">
        <div className="flex flex-col gap-2">
          {/* 코드 코멘트 스타일 라벨 */}
          <span
            className="text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {"// find me"}
          </span>

          <nav aria-label="Social links">
            <a
              href="https://github.com/chan99k"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] tracking-[0.08em] text-[var(--text-secondary)] transition-colors duration-100 hover:text-[var(--accent)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              GitHub
            </a>
          </nav>

          <p
            className="mt-2 text-[10px] tracking-[0.08em] text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            © {new Date().getFullYear()} chan99k
          </p>
        </div>
      </div>
    </footer>
  );
}
