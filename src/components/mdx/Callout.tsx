import type { ReactNode } from "react";

type CalloutTone = "note" | "warning" | "success";

type CalloutProps = {
  children: ReactNode;
  title?: string;
  tone?: CalloutTone;
};

const TONE_STYLES: Record<CalloutTone, { border: string; label: string }> = {
  note: {
    border: "border-[var(--accent)]",
    label: "note",
  },
  warning: {
    border: "border-yellow-500",
    label: "warning",
  },
  success: {
    border: "border-green-600",
    label: "success",
  },
};

export default function Callout({
  children,
  title,
  tone = "note",
}: CalloutProps) {
  const style = TONE_STYLES[tone];

  return (
    <aside
      className={`my-6 rounded-md border-l-4 ${style.border} bg-[var(--bg-subtle)] px-5 py-4 shadow-sm`}
    >
      <p
        className="mb-2 text-[11px] uppercase tracking-[0.08em] text-[var(--text-muted)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {title ?? style.label}
      </p>
      <div className="text-[15px] leading-relaxed text-[var(--text-primary)]">
        {children}
      </div>
    </aside>
  );
}
