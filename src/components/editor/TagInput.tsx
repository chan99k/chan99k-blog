"use client";

import { useState, type KeyboardEvent } from "react";

const MAX_TAGS = 10;

/** 태그를 칩으로 보여주고 Enter/쉼표로 추가, 칩의 × 또는 빈 입력에서 Backspace로 제거 */
export default function TagInput({
  value,
  onChange,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function commit(raw: string) {
    const tag = raw.trim();
    if (!tag) return;
    if (value.includes(tag)) {
      setDraft("");
      return;
    }
    if (value.length >= MAX_TAGS) return;
    onChange([...value, tag]);
    setDraft("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit(draft);
      return;
    }
    if (e.key === "Backspace" && draft === "" && value.length > 0) {
      e.preventDefault();
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div
      className="flex flex-wrap items-center gap-1.5 rounded-[var(--radius-md)] border p-2"
      style={{ borderColor: "var(--border)", background: "var(--bg-surface)" }}
    >
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2.5 py-1 text-code"
          style={{ background: "var(--bg-subtle)", color: "var(--text-primary)", fontFamily: "var(--font-code)" }}
        >
          {tag}
          <button
            type="button"
            aria-label={`${tag} 태그 삭제`}
            onClick={() => onChange(value.filter((t) => t !== tag))}
            className="leading-none"
            style={{ color: "var(--text-secondary)" }}
          >
            ×
          </button>
        </span>
      ))}
      {value.length < MAX_TAGS && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => commit(draft)}
          placeholder={value.length === 0 ? "태그 입력 후 Enter (최대 10개)" : ""}
          className="min-w-[8ch] flex-1 bg-transparent text-body outline-none"
          style={{ color: "var(--text-primary)" }}
        />
      )}
      <span className="ml-auto shrink-0 text-meta" style={{ color: "var(--text-muted)" }}>
        {value.length}/{MAX_TAGS}
      </span>
    </div>
  );
}
