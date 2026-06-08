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
      <header className="border-b border-[var(--border-subtle)] pb-10">
        <p
          className="mb-4 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {"// about-me"}
        </p>
        <h1
          className="mb-4 text-hero font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          chan99k
        </h1>
        <p
          className="mb-6 text-post text-[var(--text-secondary)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          백엔드 개발자
        </p>
        <p
          className="mb-10 text-body italic leading-relaxed text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-body)" }}
        >
          망상을 상상으로, 상상을 다시 현상으로
        </p>

        <div className="max-w-[600px] space-y-6">
          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Backend
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              Java/Spring 기반 백엔드 개발자입니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              [placeholder]
            </p>
          </div>

          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Programmatic
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              비결정적인 결과보다 결정적인 결과를 지향합니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              AI로 만든 상상을 결정적인 현상으로 바꾸는 것이 프로그래머가
              앞으로 가져야 할 역할이라 생각합니다.
            </p>
          </div>

          <div>
            <p
              className="mb-1 text-meta font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Continuous
            </p>
            <p
              className="leading-relaxed text-[var(--text-primary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              학습 기록을 남기고, 그를 바탕으로 피드백 루프를 만들어갑니다.
            </p>
            <p
              className="mt-1 text-meta leading-relaxed text-[var(--text-secondary)]"
              style={{ fontFamily: "var(--font-body)" }}
            >
              [placeholder]
            </p>
          </div>
        </div>
      </header>

      <section className="grid gap-10 border-b border-[var(--border-subtle)] py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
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

      <section className="grid gap-10 border-b border-[var(--border-subtle)] py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          stack
        </h2>
        <div className="grid gap-6 md:grid-cols-3">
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

      <section className="grid gap-10 py-10 md:grid-cols-[220px_1fr]">
        <h2
          className="text-post font-bold leading-tight tracking-title text-[var(--text-primary)]"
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
