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
    items: ["Spring Boot", "Spring Modulith", "Kotlin", "Java"],
  },
  {
    title: "Reliability",
    items: ["Redis", "PostgreSQL", "Kafka", "Outbox", "Idempotency"],
  },
  {
    title: "Delivery",
    items: ["Docker", "Cloudflare Pages", "GitHub Actions", "Next.js"],
  },
];

const PRINCIPLES = [
  "중복 처리, 이벤트 전달, 장애 전파처럼 운영에서 비용이 커지는 문제를 먼저 의심합니다.",
  "모듈 경계와 데이터 흐름을 문서화해 팀원이 같은 모델로 시스템을 이해하도록 만듭니다.",
  "블로그 글은 구현 기록이 아니라 설계 판단과 트레이드오프를 재사용 가능한 형태로 남기는 것을 목표로 합니다.",
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-[var(--width-content)] px-6 py-12 md:px-12 md:py-16">
      <header className="border-b border-[var(--border-subtle)] pb-10">
        <p
          className="mb-4 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          {"// about"}
        </p>
        <h1
          className="text-section font-bold leading-tight tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          백엔드 시스템의 신뢰성과 경계를 기록합니다.
        </h1>
        <p className="mt-6 max-w-[680px] text-body leading-relaxed text-[var(--text-secondary)]">
          chan99k는 Spring/Kotlin 기반 백엔드 개발자로, 결제 멱등성,
          이벤트 기반 아키텍처, Modular Monolith 같은 주제를 중심으로
          실무적인 설계 판단을 탐구합니다.
        </p>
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
