import Link from "next/link";

/**
 * 로고 사이즈 프리셋
 * nav: 네비게이션 바 (18px)
 * card: 카드/썸네일 (24px)
 * page: 페이지 타이틀 (32px)
 */
type LogoSize = "nav" | "card" | "page";

interface LogoProps {
  size?: LogoSize;
  tagline?: string;
  className?: string;
}

const SIZE_MAP: Record<LogoSize, string> = {
  nav: "18px",
  card: "24px",
  page: "32px",
} as const;

const TAGLINE_SIZE_MAP: Record<LogoSize, string> = {
  nav: "10px",
  card: "11px",
  page: "12px",
} as const;

export default function Logo({ size = "nav", tagline, className }: LogoProps) {
  const fontSize = SIZE_MAP[size];
  const taglineSize = TAGLINE_SIZE_MAP[size];

  return (
    <Link
      href="/"
      className={className}
      style={{
        display: "inline-flex",
        flexDirection: "column",
        gap: tagline ? "4px" : 0,
      }}
    >
      <span
        style={{
          fontFamily: "var(--font-heading)",
          fontWeight: 700,
          fontSize,
          letterSpacing: "-0.02em",
          lineHeight: 1,
          color: "var(--text-primary)",
        }}
      >
        chan99k<span
          style={{
            marginLeft: "-0.2em",
            fontWeight: 400,
            fontStyle: "italic",
            color: "var(--accent)",
          }}
        >
          &apos;s
        </span>
      </span>
      {tagline && (
        <span
          style={{
            fontFamily: "var(--font-heading)",
            fontSize: taglineSize,
            fontWeight: 400,
            letterSpacing: "0.08em",
            color: "var(--text-secondary)",
          }}
        >
          {tagline}
        </span>
      )}
    </Link>
  );
}
