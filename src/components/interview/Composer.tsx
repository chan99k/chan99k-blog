"use client";

import { useRef, useState, type KeyboardEvent } from "react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  placeholder?: string;
}

const MIC_NOTICE = "음성 답변은 준비 중인 기능입니다";

/**
 * 진입·채팅 양쪽에서 쓰는 입력 카드.
 *
 * 마이크는 시각적으로는 존재하되 동작하지 않는다. `disabled` 속성 대신
 * `aria-disabled`를 쓰는 이유는, disabled 버튼은 클릭 이벤트가 아예 발생하지
 * 않아서 "준비 중"이라고 알려줄 기회 자체가 없기 때문이다.
 */
export default function Composer({
  value,
  onChange,
  onSubmit,
  disabled = false,
  placeholder = "답변을 입력하세요…",
}: Props) {
  const [micNotice, setMicNotice] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const canSubmit = value.trim().length > 0 && !disabled;

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Shift+Enter는 줄바꿈. Enter 단독일 때만 전송한다.
    if (e.key !== "Enter" || e.shiftKey) return;
    // 한글 입력 중 Enter는 조합 확정이지 전송이 아니다 —
    // 이걸 빼면 "됩니다" 조합 도중 엔터에 문장이 잘려 나간다.
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (canSubmit) onSubmit();
  };

  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  return (
    <div className="w-full">
      <div
        className="flex w-full items-end gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3"
        style={{
          boxShadow: "0 0 0 1px var(--glow-wide), 0 8px 40px var(--glow), 0 2px 12px var(--glow-wide)",
        }}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            autoGrow();
          }}
          onKeyDown={handleKeyDown}
          className="max-h-[200px] flex-1 resize-none bg-transparent py-1.5 leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          style={{ fontFamily: "var(--font-body)", fontSize: "var(--font-size-body)" }}
        />

        <button
          type="button"
          aria-disabled="true"
          aria-label={MIC_NOTICE}
          title={MIC_NOTICE}
          onClick={() => setMicNotice(true)}
          className="flex h-9 w-9 shrink-0 cursor-not-allowed items-center justify-center rounded-pill text-[var(--text-muted)] opacity-45 transition-opacity hover:opacity-70"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="22" />
          </svg>
        </button>

        <button
          type="button"
          onClick={onSubmit}
          disabled={!canSubmit}
          aria-label="답변 전송"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-[var(--accent)] text-white transition-opacity disabled:opacity-25"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="12" y1="19" x2="12" y2="5" />
            <polyline points="5 12 12 5 19 12" />
          </svg>
        </button>
      </div>

      <p
        aria-live="polite"
        className="mt-2 h-4 text-center text-meta text-[var(--text-muted)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {micNotice ? MIC_NOTICE : ""}
      </p>
    </div>
  );
}
