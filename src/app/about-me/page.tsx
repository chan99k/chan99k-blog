import type { Metadata } from "next";
import { createMetadata } from "@/lib/metadata";

export const metadata: Metadata = createMetadata({
  title: "about-me",
  description:
    "Spring과 Kotlin을 중심으로 신뢰성 있는 백엔드 시스템을 설계하고 기록하는 개발자 chan99k 소개",
  path: "/about-me",
});

const STACK_GROUPS = [
  {
    title: "Backend",
    items: ["[placeholder]"],
  },
  {
    title: "Reliability",
    items: ["[placeholder]"],
  },
  {
    title: "Delivery",
    items: ["[placeholder]"],
  },
];

const PRINCIPLES = [
  "[placeholder] focus 항목이 작성될 예정입니다.",
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-[var(--width-content)] px-6 py-12 md:px-12 md:py-16">
      <header className="animate-fade-in border-b border-[var(--border-subtle)] pb-10">
        <p
          className="code-label mb-4"
        >
          {"// about-me"}
        </p>
        <h1
          className="mb-3 font-bold leading-none tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)", fontSize: "clamp(4rem, 8vw, 6rem)" }}
        >
          chan99k
        </h1>
        <p
          className="mb-2 text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)", fontSize: "clamp(1.25rem, 2.5vw, 1.75rem)" }}
        >
          백엔드 개발자
        </p>
        <p
          className="mb-10 italic text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)", fontSize: "clamp(1rem, 2vw, 1.25rem)" }}
        >
          망상을 상상으로, 상상을 다시 현상으로
        </p>

        <p
          className="max-w-[600px] leading-relaxed text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          [placeholder] 자기소개 줄글이 작성될 예정입니다.
        </p>
      </header>

      <section className="animate-fade-in animate-delay-1 grid gap-10 border-b border-[var(--border-subtle)] py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="border-l-2 border-[var(--accent)] pl-3 text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          focus
        </h2>
        <ul className="space-y-4">
          {PRINCIPLES.map((principle) => (
            <li
              key={principle}
              className="border-l-2 border-[var(--border)] pl-4 text-body leading-relaxed text-[var(--text-secondary)]"
            >
              {principle}
            </li>
          ))}
        </ul>
      </section>

      <section className="animate-fade-in animate-delay-2 grid gap-10 border-b border-[var(--border-subtle)] py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="border-l-2 border-[var(--accent)] pl-3 text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          stack
        </h2>
        <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3">
          {STACK_GROUPS.map((group) => (
            <section key={group.title}>
              <h3
                className="mb-3 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {group.title}
              </h3>
              <div className="flex flex-wrap gap-2">
                {group.items.map((item) => (
                  <span
                    key={item}
                    className="rounded-sm border border-[var(--border)] px-2.5 py-1 text-[12px] text-[var(--text-secondary)]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {item}
                  </span>
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>

      <section className="animate-fade-in animate-delay-3 grid gap-10 py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="border-l-2 border-[var(--accent)] pl-3 text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          contact
        </h2>
        <div className="flex flex-wrap gap-3">
          <a
            href="https://github.com/chan99k"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm border border-[var(--border)] px-4 py-2 text-nav text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            GitHub
          </a>
          <a
            href="mailto:kjkj5868@gmail.com"
            className="rounded-sm border border-[var(--border)] px-4 py-2 text-nav text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Email
          </a>
        </div>
      </section>
    </div>
  );
}
