"use client";

import type { PostEvent, PostState, TransitionCommand } from "@/lib/adminApi";
import { allowedTransitions, COMMAND_LABELS, CONFIRM_REQUIRED, STATE_LABELS } from "./transitions";
import EventTimeline from "./EventTimeline";

type StateActionsProps = {
  state: PostState;
  saved: boolean;
  pendingCommand: TransitionCommand | null;
  onTransition: (command: TransitionCommand) => void;
  /** 값이 있으면 전이 버튼 대신 이 안내를 보인다(이벤트 기록과 frontmatter 가 어긋난 글 등) */
  blockedReason?: string | null;
};

/**
 * 상태 배지 + 전이 버튼 — 편집기 맨 위, 저장 상태 줄 옆에 붙는 압축형.
 *
 * 예전에는 이 패널이 에디터·미리보기 아래, 고정 하단바 밑에 있어 스크롤해야만
 * 보였다(2회차 리뷰 지적). 가장 자주 누르는 조작(검토 요청/발행/보관/복구)이라
 * 맨 위로 올리고, 자주 보지 않는 이벤트 이력만 아래 접이식으로 남긴다.
 */
export function StateActionsBar({ state, saved, pendingCommand, onTransition, blockedReason }: StateActionsProps) {
  const actions = allowedTransitions(state);

  function handleClick(command: TransitionCommand) {
    const confirmMessage = CONFIRM_REQUIRED[command];
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    onTransition(command);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className="rounded-[var(--radius-pill)] px-3 py-1 text-code font-bold"
        style={{ background: "var(--bg-subtle)", color: "var(--accent)", fontFamily: "var(--font-code)" }}
      >
        {STATE_LABELS[state]}
      </span>

      {blockedReason ? (
        <span className="text-meta" style={{ color: "var(--text-muted)" }}>
          {blockedReason}
        </span>
      ) : !saved ? (
        <span className="text-meta" style={{ color: "var(--text-muted)" }}>
          저장 후 상태를 바꿀 수 있습니다.
        </span>
      ) : (
        actions.map((command) => (
          <button
            key={command}
            type="button"
            disabled={pendingCommand !== null}
            onClick={() => handleClick(command)}
            className="rounded-[var(--radius-sm)] border px-3 py-1.5 text-code disabled:opacity-50"
            style={{ borderColor: "var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-code)" }}
          >
            {pendingCommand === command ? "처리 중…" : COMMAND_LABELS[command]}
          </button>
        ))
      )}
    </div>
  );
}

/** 이벤트 이력 — 자주 보지 않으므로 접은 채로 시작하는 <details> */
export function EventHistorySection({ events }: { events: PostEvent[] }) {
  return (
    <details className="rounded-[var(--radius-md)] border p-4" style={{ borderColor: "var(--border)" }}>
      <summary className="code-label cursor-pointer select-none">{"// 이벤트 이력"}</summary>
      <div className="mt-3">
        <EventTimeline events={events} />
      </div>
    </details>
  );
}
