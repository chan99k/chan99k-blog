"use client";

import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";

interface InsertSpec {
  label: string;
  /** 선택 영역을 before+selected+after로 감싼다. placeholder는 선택이 없을 때 selected 자리에 들어간다 */
  before: string;
  after: string;
  placeholder: string;
}

const ITEMS: InsertSpec[] = [
  { label: "H2", before: "## ", after: "", placeholder: "제목" },
  { label: "B", before: "**", after: "**", placeholder: "굵은 글씨" },
  { label: "</>", before: "`", after: "`", placeholder: "code" },
  { label: "링크", before: "[", after: "](https://)", placeholder: "링크 텍스트" },
  { label: "목록", before: "- ", after: "", placeholder: "목록 항목" },
  { label: "인용", before: "> ", after: "", placeholder: "인용문" },
];

/**
 * 선택 영역을 markdown 기호로 감싸고 커서를 적절히 옮긴다. textarea의 실제 DOM
 * selection을 직접 다뤄야 undo 스택이 끊기지 않는다 - value를 통째로 바꾸는
 * React state 갱신만으로는 브라우저 기본 undo(Cmd+Z)가 매 삽입마다 끊긴다.
 */
function applyInsert(textarea: HTMLTextAreaElement, spec: InsertSpec, onChange: (value: string) => void) {
  const { selectionStart, selectionEnd, value } = textarea;
  const selected = value.slice(selectionStart, selectionEnd);
  const content = selected || spec.placeholder;
  const inserted = `${spec.before}${content}${spec.after}`;

  textarea.setRangeText(inserted, selectionStart, selectionEnd, "select");
  // placeholder를 넣은 경우 다음 입력이 그 자리를 바로 덮도록 선택을 content 구간에 맞춘다
  const contentStart = selectionStart + spec.before.length;
  textarea.setSelectionRange(contentStart, contentStart + content.length);
  onChange(textarea.value);
  textarea.focus();
}

export default function MarkdownToolbar({
  textareaRef,
  onChange,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5"
      style={{ borderColor: "var(--border)", background: "var(--bg-subtle)" }}
      role="toolbar"
      aria-label="마크다운 서식"
    >
      {ITEMS.map((spec) => (
        <button
          key={spec.label}
          type="button"
          onClick={() => {
            const el = textareaRef.current;
            if (el) applyInsert(el, spec, onChange);
          }}
          className="rounded-[var(--radius-sm)] px-2.5 py-1 text-code transition-colors"
          style={{ fontFamily: "var(--font-code)", color: "var(--text-secondary)" }}
          onMouseDown={(e) => e.preventDefault()}
          title={spec.label}
        >
          {spec.label}
        </button>
      ))}
    </div>
  );
}

/** textarea에서 Tab = 들여쓰기(2 space), Shift+Tab = 내어쓰기. 포커스 이동을 막는다 */
export function handleTabIndent(e: ReactKeyboardEvent<HTMLTextAreaElement>, onChange: (v: string) => void) {
  if (e.key !== "Tab") return;
  e.preventDefault();
  const el = e.currentTarget;
  const { selectionStart, selectionEnd } = el;

  if (!e.shiftKey) {
    el.setRangeText("  ", selectionStart, selectionEnd, "end");
    onChange(el.value);
    return;
  }

  // Shift+Tab: 커서 바로 앞 2칸이 공백이면 지운다
  const before = el.value.slice(Math.max(0, selectionStart - 2), selectionStart);
  if (before === "  ") {
    el.setRangeText("", selectionStart - 2, selectionStart, "end");
    onChange(el.value);
  }
}
