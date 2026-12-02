import type { Metadata } from "next";
import Link from "next/link";
import { createMetadata, SITE_DESCRIPTION } from "@/lib/metadata";
import IdentityBlock from "@/components/IdentityBlock";
import InviteNotice from "@/components/home/InviteNotice";

export const metadata: Metadata = createMetadata({
  title: "chan99k's",
  description: SITE_DESCRIPTION,
  path: "/",
});

const LINKS = [
  { href: "/blog", label: "글", note: "백엔드와 인프라를 다루며 남긴 기록" },
  { href: "/projects", label: "프로젝트", note: "만든 것과 그 과정에서 내린 결정" },
];

/**
 * 임시 첫 화면. 면접이 `/interview` 로 옮겨 가면서(ADR-045 결정 1) 비게 된 자리를 채운다.
 * 포트폴리오 본체와 채팅바는 다음 조각의 일이라, 여기에는 이미 있는 것만 둔다:
 * 소개 카드, 글과 프로젝트로 가는 길, 그리고 초대 링크로 들어온 사람에게 줄 안내.
 */
export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-[var(--width-narrow)] px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)] md:py-16">
      <InviteNotice />

      <header className="animate-fade-in">
        <p className="code-label mb-4">{"// home"}</p>
        <h1
          className="mb-6 font-bold leading-none tracking-heading text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)", fontSize: "clamp(3rem, 7vw, 4.5rem)" }}
        >
          chan99k
        </h1>
        <IdentityBlock />
      </header>

      <nav aria-label="둘러보기" className="animate-fade-in animate-delay-1 mt-10">
        <ul className="grid gap-4 sm:grid-cols-2">
          {LINKS.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="block h-full rounded-md border border-[var(--border)] p-5 transition-colors hover:border-[var(--accent)]"
              >
                <span
                  className="block text-post font-bold text-[var(--text-primary)]"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {link.label}
                </span>
                <span
                  className="mt-1 block text-meta text-[var(--text-secondary)]"
                  style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all" }}
                >
                  {link.note}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
