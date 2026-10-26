"use client";

import type { PostEvent, PostState, TransitionCommand } from "@/lib/adminApi";
import { allowedTransitions, COMMAND_LABELS, CONFIRM_REQUIRED, STATE_LABELS } from "./transitions";
import EventTimeline from "./EventTimeline";

export default function StatePanel({
  state,
  events,
  saved,
  pendingCommand,
  onTransition,
}: {
  state: PostState;
  events: PostEvent[];
  /** 아직 한 번도 저장되지 않은 새 글 - 전이는 저장 후에만 가능하다 */
  saved: boolean;
  pendingCommand: TransitionCommand | null;
  onTransition: (command: TransitionCommand) => void;
}) {
  const actions = allowedTransitions(state);

  function handleClick(command: TransitionCommand) {
    const confirmMessage = CONFIRM_REQUIRED[command];
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    onTransition(command);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <span className="code-label">{"// 상태"}</span>
        <span
          className="rounded-[var(--radius-pill)] px-3 py-1 text-code font-bold"
          style={{ background: "var(--bg-subtle)", color: "var(--accent)", fontFamily: "var(--font-code)" }}
        >
          {STATE_LABELS[state]}
        </span>
      </div>

      {!saved ? (
        <p className="text-meta" style={{ color: "var(--text-muted)" }}>
          아직 저장되지 않았습니다. 먼저 저장해야 상태를 바꿀 수 있습니다.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.length === 0 && (
            <p className="text-meta" style={{ color: "var(--text-muted)" }}>
              이 상태에서는 더 바꿀 것이 없습니다.
            </p>
          )}
          {actions.map((command) => (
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
          ))}
        </div>
      )}

      <div>
        <p className="code-label mb-2">{"// 이벤트 이력"}</p>
        <EventTimeline events={events} />
      </div>
    </div>
  );
}
