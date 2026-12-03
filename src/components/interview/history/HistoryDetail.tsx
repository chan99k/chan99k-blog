"use client";

import { useState } from "react";
import AssistantText from "@/components/interview/AssistantText";
import ResultCard from "@/components/interview/ResultCard";
import { deleteThenRefresh, readHistory, seoulDay, topicLabel, type HistoryDetail } from "@/lib/historyApi";
import { messageFor, needsOwnerLogin } from "@/lib/interviewApi";
import LoadNotice from "./LoadNotice";
import { useLoad } from "./useLoad";

const LABEL = { fontFamily: "var(--font-label)" } as const;
const BODY = { fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" } as const;

interface Props {
  sessionId: string;
  loginHref: string;
}

/**
 * 지난 면접 하나. 세로로 세 구획이다(C9K-418 결정 2): 질문과 대화, 종료 리포트, 표현 후보.
 * 읽기 전용이고 여기서 대화를 이어 가지 않는다. 바꿀 수 있는 것은 "지우기" 하나다.
 */
export default function HistoryDetailView({ sessionId, loginHref }: Props) {
  const [state, setDetail] = useLoad(() => readHistory(sessionId));
  // 지우기는 두 번 눌러야 한다. 되돌릴 수 없어서다
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<{ message: string; login: boolean } | null>(null);
  // 손상된 기록을 통째로 치웠다. 보여 줄 요약이 없다
  const [gone, setGone] = useState(false);

  if (gone) {
    return (
      <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
        읽을 수 없던 이 면접의 기록을 지웠습니다.
      </p>
    );
  }
  if (state.phase !== "ready") return <LoadNotice state={state} loginHref={loginHref} />;
  const detail = state.data;
  const { session, messages, report } = detail;
  const deleted = session.deletedAt !== null;
  const unreadable = detail.unreadable ?? [];
  const unavailable = detail.unavailable ?? [];

  async function remove() {
    setDeleting(true);
    setProblem(null);
    try {
      const outcome = await deleteThenRefresh(sessionId, detail);
      if (!outcome.ok) {
        // 실패해도 일부는 지워졌을 수 있다. 다시 불러온 상세로 바꿔 지금 남은 것을 보여 준다
        setDetail(outcome.detail);
        setProblem({ message: messageFor(outcome.error), login: needsOwnerLogin(outcome.error) });
        return;
      }
      if (outcome.session === null) {
        setGone(true);
        return;
      }
      const next: HistoryDetail = {
        session: outcome.session,
        messages: null,
        report: null,
        candidates: detail.candidates,
        unreadable: [],
        unavailable: [],
      };
      setDetail(next);
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-12">
      <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
        {seoulDay(session.startedAt)} / {topicLabel(session.topic)} / {session.turnCount}턴
      </p>

      <section aria-labelledby="history-transcript">
        <h2 id="history-transcript" className="code-label mb-4">
          {"// 질문과 대화"}
        </h2>
        {messages ? (
          <div className="flex w-full flex-col gap-6">
            {messages.map((message, index) => (
              <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 leading-relaxed text-[var(--text-primary)]"
                      : "max-w-[92%] leading-relaxed text-[var(--text-primary)]"
                  }
                  style={BODY}
                >
                  {/* 면접 화면(Chat)과 같은 규칙이다. 면접관의 글만 서식을 그리고 내 답은 친 그대로다 */}
                  {message.role === "assistant" ? <AssistantText text={message.content} /> : message.content}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-body text-[var(--text-secondary)]" style={BODY}>
            {deleted
              ? `${seoulDay(session.deletedAt ?? "")}에 대화 원문과 리포트를 지웠습니다.`
              : unavailable.includes("transcript")
                ? "지금 대화 원문을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요."
                : unreadable.includes("transcript")
                  ? "저장된 대화 원문을 읽지 못했습니다. 아래에서 이 면접을 지울 수 있습니다."
                  : "대화 원문을 찾지 못했습니다."}
          </p>
        )}
      </section>

      <section aria-labelledby="history-report">
        <h2 id="history-report" className="sr-only">
          종료 리포트
        </h2>
        {report ? (
          <ResultCard report={report} />
        ) : (
          <p className="text-body text-[var(--text-secondary)]" style={BODY}>
            {deleted
              ? "종료 리포트는 지워졌습니다."
              : unavailable.includes("report")
                ? "지금 종료 리포트를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요."
                : unreadable.includes("report")
                  ? "저장된 종료 리포트를 읽지 못했습니다."
                  : "이 면접은 종료 리포트가 만들어지지 않았습니다."}
          </p>
        )}
      </section>

      <section aria-labelledby="history-candidates">
        <h2 id="history-candidates" className="code-label mb-4">
          {"// 표현 후보"}
        </h2>
        {/* 조각 7b 의 자리. 후보와 처리 결과(승인됨, 버림, 대기 중)가 여기에 온다 */}
        <p className="text-body text-[var(--text-secondary)]" style={BODY}>
          이 면접에서 나온 표현 후보가 없습니다. 답변에서 후보를 뽑는 기능은 아직 준비 중입니다.
        </p>
      </section>

      {deleted ? null : (
        <section aria-labelledby="history-delete" className="border-t border-[var(--border-subtle)] pt-6">
          <h2 id="history-delete" className="sr-only">
            지우기
          </h2>
          {confirming ? (
            <div className="flex flex-col gap-3">
              <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
                이 면접의 대화 원문과 종료 리포트를 지웁니다. 되돌릴 수 없습니다. 날짜와 턴 수는 통계에 남습니다.
              </p>
              <div className="flex gap-4 text-meta" style={LABEL}>
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={deleting}
                  className="underline underline-offset-4 disabled:opacity-50"
                >
                  {deleting ? "지우는 중…" : "지우기"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                  className="text-[var(--text-muted)] underline underline-offset-4"
                >
                  취소
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="text-meta text-[var(--text-muted)] underline underline-offset-4"
              style={LABEL}
            >
              이 면접 지우기
            </button>
          )}
        </section>
      )}
      {/* 지우기 단추 밖에 둔다. 실패 뒤 다시 불러온 상세가 이미 지워진 상태여도 문구가 보이게 */}
      {problem ? (
        <p role="alert" className="mt-3 text-body leading-relaxed text-[var(--text-muted)]">
          {problem.message}
          {problem.login ? (
            <>
              {" "}
              <a href={loginHref} className="underline underline-offset-4">
                로그인하러 가기
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
