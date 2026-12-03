"use client";

import { useEffect, useRef, useState } from "react";
import AssistantText from "@/components/interview/AssistantText";
import ResultCard from "@/components/interview/ResultCard";
import {
  confirmsCleared,
  deleteThenRefresh,
  hasLeftoverCandidates,
  readHistory,
  refreshAfterUnreadableDelete,
  seoulDay,
  topicLabel,
} from "@/lib/historyApi";
import { emptyReason, EXPORT_HINT, statusLabel, truncatedNote, type CandidateView } from "@/lib/reviewApi";
import { messageFor, needsOwnerLogin } from "@/lib/interviewApi";
import LoadNotice from "./LoadNotice";
import UnreadableDelete from "./UnreadableDelete";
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
  // 지우기는 성공했는데 상세를 다시 읽지 못했다(C9K-451). 지우기의 실패가 아니라서 지우기 단추 밑에 두지 않는다
  const [reloadProblem, setReloadProblem] = useState<{ message: string; login: boolean } | null>(null);
  // 지운 면접에 남은 후보를 치웠다(C9K-438). 단추가 사라지므로 포커스를 구획 제목으로 옮기고
  // 늘 그려 두는 status 영역에 결과를 적어 화면 읽기 도구가 읽게 한다
  const [cleared, setCleared] = useState(false);
  const candidatesHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (cleared) candidatesHeading.current?.focus();
  }, [cleared]);

  if (gone) {
    return (
      <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
        읽을 수 없던 이 면접의 기록을 지웠습니다.
      </p>
    );
  }
  // 지우기는 성공했는데 상세를 다시 읽지 못했다(C9K-451)
  if (reloadProblem !== null) {
    return (
      <p role="alert" className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
        기록은 지웠지만 지운 뒤의 상세를 다시 읽지 못했습니다. {reloadProblem.message} 새로 고쳐 주세요.
        {reloadProblem.login ? (
          <>
            {" "}
            <a href={loginHref} className="underline underline-offset-4">
              로그인하러 가기
            </a>
          </>
        ) : null}
      </p>
    );
  }
  // 목록용 요약은 멀쩡한데 기록 본문이 깨졌다(C9K-441). 목록에는 보통 기록으로 나와 여기까지 온다.
  // 저장소의 일시적인 실패(INTERNAL_ERROR)와 달리 다시 열어도 같으니 지우기를 권한다
  if (state.phase === "failed" && state.code === "RECORD_UNREADABLE") {
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
          저장된 기록이 손상돼 이 면접을 열 수 없습니다. 다시 열어도 같습니다. 아래에서 이 기록을 지울 수 있습니다.
        </p>
        <UnreadableDelete
          sessionId={sessionId}
          loginHref={loginHref}
          onDeleted={async (session) => {
            // 그 사이에 기록이 고쳐졌으면 지운 뒤의 상세를 다시 읽는다. 읽기가 실패해도 던지지 않는다
            const outcome = await refreshAfterUnreadableDelete(sessionId, session);
            if (outcome.kind === "gone") setGone(true);
            else if (outcome.kind === "detail") setDetail(outcome.detail);
            else setReloadProblem({ message: outcome.message, login: outcome.login });
          }}
        />
      </div>
    );
  }
  if (state.phase !== "ready") return <LoadNotice state={state} loginHref={loginHref} />;
  const detail = state.data;
  const { session, messages, report } = detail;
  const deleted = session.deletedAt !== null;
  // 분류가 지우기와 겹쳐 지운 면접에 후보 문서가 남았다(C9K-438). 지우기를 다시 불러 치운다
  const leftover = hasLeftoverCandidates(detail);
  const unreadable = detail.unreadable ?? [];
  const unavailable = detail.unavailable ?? [];

  async function remove() {
    const clearing = leftover;
    setDeleting(true);
    setProblem(null);
    setCleared(false);
    try {
      const outcome = await deleteThenRefresh(sessionId, detail);
      if (!outcome.ok) {
        // 실패해도 일부는 지워졌을 수 있다. 다시 불러온 상세로 바꿔 지금 남은 것을 보여 준다
        setDetail(outcome.detail);
        setProblem({ message: messageFor(outcome.error), login: needsOwnerLogin(outcome.error) });
        return;
      }
      if (outcome.detail === null) {
        setGone(true);
        return;
      }
      // 지운 뒤의 상세는 다시 불러온 것이다(C9K-441). 후보를 한 번 더 지우다 실패해 문서가 남았으면
      // "남은 후보 치우기"가 다시 보이고, 확인하지 못했으면 그렇다고 말한다
      setDetail(outcome.detail);
      setConfirming(false);
      // 확인하지 못했으면 "치웠습니다"를 세우지 않는다. "확인하지 못함" 문구만 보인다
      if (clearing && confirmsCleared(outcome.detail)) setCleared(true);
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
        <h2 id="history-candidates" ref={candidatesHeading} tabIndex={-1} className="code-label mb-4">
          {"// 표현 후보"}
        </h2>
        <Candidates
          candidates={detail.candidates}
          dropped={detail.droppedCandidates}
          truncated={truncatedNote(detail.candidatesTruncated, detail.consideredTurns)}
          deleted={deleted}
          leftover={leftover}
          hasTranscript={session.hasTranscript}
          unreadable={unreadable.includes("candidates")}
          unavailable={unavailable.includes("candidates")}
        />
        {leftover ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
              지우는 동안 끝난 후보 뽑기가 이 면접의 표현 후보를 남겼습니다. 남은 후보에는 지운 대화의 답변
              조각이 들어 있습니다. 치우면 되돌릴 수 없습니다.
            </p>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={deleting}
              className="self-start text-meta underline underline-offset-4 disabled:opacity-50"
              style={LABEL}
            >
              {deleting ? "치우는 중…" : "남은 후보 치우기"}
            </button>
          </div>
        ) : null}
        {/* 비어 있을 때도 그려 둔다. 나중에 생긴 live 영역은 읽히지 않을 수 있다 */}
        <p role="status" className={cleared ? "mt-3 text-meta text-[var(--text-muted)]" : "sr-only"} style={LABEL}>
          {cleared ? "남은 표현 후보를 치웠습니다." : ""}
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
                이 면접의 대화 원문, 종료 리포트, 표현 후보를 지웁니다. 승인했지만 아직 파일로 옮기지 않은
                후보도 함께 지워집니다. 이미 파일로 옮긴 표현은 남습니다. 되돌릴 수 없습니다. 날짜와 턴 수는
                통계에 남습니다.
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

/**
 * 그 면접에서 나온 표현 후보와 처리 결과(C9K-418 결정 2). 읽기 전용이다. 승인과 버림은 승인 화면에서 한다.
 * 모델이 쓴 문단과 답변 조각은 글자로만 그린다.
 */
function Candidates({
  candidates,
  dropped,
  truncated,
  deleted,
  leftover,
  hasTranscript,
  unreadable,
  unavailable,
}: {
  candidates: CandidateView[] | null;
  dropped: number | undefined;
  truncated: string | null;
  deleted: boolean;
  leftover: boolean;
  hasTranscript: boolean;
  unreadable: boolean;
  unavailable: boolean;
}) {
  if (deleted) {
    // 남은 문서가 있으면 "함께 지웠습니다"라고 말하지 않는다. 치우기 안내는 부모가 그린다
    if (leftover) return null;
    // 남았는지 확인하지 못했다. 함께 지웠다고 단정하지 않는다(C9K-441)
    if (unavailable) {
      return (
        <p className="text-body text-[var(--text-secondary)]" style={BODY}>
          표현 후보가 남았는지 지금 확인하지 못했습니다. 잠시 뒤 다시 열어 주세요.
        </p>
      );
    }
    return (
      <p className="text-body text-[var(--text-secondary)]" style={BODY}>
        표현 후보도 함께 지웠습니다. 이미 파일로 옮긴 표현은 남아 있습니다.
      </p>
    );
  }
  if (unavailable || unreadable) {
    return (
      <p className="text-body text-[var(--text-secondary)]" style={BODY}>
        {unavailable
          ? "지금 표현 후보를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요."
          : "저장된 표현 후보를 읽지 못했습니다."}
      </p>
    );
  }
  if (candidates === null) {
    return (
      <p className="text-body text-[var(--text-secondary)]" style={BODY}>
        아직 이 면접에서 후보를 뽑지 않았습니다.
        {hasTranscript ? (
          <>
            {" "}
            <a href="/interview/review" className="underline underline-offset-4">
              승인 화면에서 뽑기
            </a>
          </>
        ) : null}
      </p>
    );
  }
  const truncatedLine = truncated ? (
    <p className="text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
      {truncated}
    </p>
  ) : null;
  if (candidates.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-body text-[var(--text-secondary)]" style={BODY}>
          {emptyReason(dropped)}
        </p>
        {truncatedLine}
      </div>
    );
  }
  const anyApproved = candidates.some((c) => c.status === "approved");
  return (
    <div className="flex flex-col gap-6">
      {truncatedLine}
      {anyApproved ? (
        <p className="text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
          {EXPORT_HINT}
        </p>
      ) : null}
      <ul className="flex flex-col gap-6">
        {candidates.map((c) => (
          <li key={c.id} className="flex flex-col gap-2">
            <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
              {statusLabel(c.status)}
              {c.decidedAt ? ` / ${seoulDay(c.decidedAt)}` : ""}
              {c.status === "approved" && c.approvedText !== c.text ? " / 고쳐서 승인" : ""}
            </p>
            <p
              className={
                c.status === "discarded"
                  ? "whitespace-pre-wrap leading-relaxed text-[var(--text-muted)]"
                  : "whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]"
              }
              style={BODY}
            >
              {c.status === "approved" ? c.approvedText : c.text}
            </p>
            <p className="whitespace-pre-wrap text-meta leading-relaxed text-[var(--text-muted)]" style={BODY}>
              근거: {c.evidence.quote}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
