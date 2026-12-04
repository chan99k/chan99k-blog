"use client";

import type { PostEvent, PostEventType } from "@/lib/adminApi";

const EVENT_LABELS: Record<PostEventType, string> = {
  created: "생성",
  edited: "수정",
  submitted: "검토 요청",
  returned: "되돌림",
  published: "발행",
  unpublished: "발행 취소",
  archived: "보관",
  restored: "복구",
};

function formatAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/** append-only 이벤트 로그를 최신순 타임라인으로 보여준다. 이벤트는 "무엇을 했는지"만 - 값은 안 싣는다(ADR-038 취지) */
export default function EventTimeline({ events }: { events: PostEvent[] }) {
  if (events.length === 0) {
    return (
      <p className="text-meta" style={{ color: "var(--text-muted)" }}>
        아직 저장된 이력이 없습니다.
      </p>
    );
  }

  const ordered = [...events].reverse();

  return (
    <ol className="flex flex-col gap-2">
      {ordered.map((event, i) => (
        <li key={`${event.type}-${event.at}-${i}`} className="flex items-baseline gap-2 text-code">
          <span
            className="rounded-[var(--radius-sm)] px-1.5 py-0.5"
            style={{ background: "var(--bg-subtle)", color: "var(--accent)", fontFamily: "var(--font-code)" }}
          >
            {EVENT_LABELS[event.type]}
          </span>
          <span style={{ color: "var(--text-secondary)" }}>{formatAt(event.at)}</span>
          {event.type === "created" && event.adoptedFrom && (
            <span style={{ color: "var(--text-muted)" }}>
              (기존 글, {event.adoptedFrom === "published" ? "발행" : "초안"} 상태에서 기록 시작)
            </span>
          )}
          {event.type === "edited" && event.fields && event.fields.length > 0 && (
            <span style={{ color: "var(--text-muted)" }}>({event.fields.join(", ")})</span>
          )}
        </li>
      ))}
    </ol>
  );
}
