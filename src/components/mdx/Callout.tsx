import type { ReactNode } from "react";

type CalloutTone = "note" | "warning" | "success";

type CalloutProps = {
  children: ReactNode;
  title?: string;
  tone?: CalloutTone;
};

const TONE_LABELS: Record<CalloutTone, string> = {
  note: "note",
  warning: "warning",
  success: "success",
};

export default function Callout({
  children,
  title,
  tone = "note",
}: CalloutProps) {
  return (
    <aside className="my-6 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-5 py-4 shadow-sm">
      <p
        className="mb-2 text-[11px] uppercase tracking-[0.08em] text-[var(--accent)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {title ?? TONE_LABELS[tone]}
      </p>
      <div className="text-[15px] leading-relaxed text-[var(--text-primary)]">
        {children}
      </div>
    </aside>
  );
}
