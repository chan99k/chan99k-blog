"use client";

import { useState } from "react";
import { deleteHistory, runAfterDelete, type SessionSummary } from "@/lib/historyApi";
import { messageFor, needsOwnerLogin } from "@/lib/interviewApi";

const LABEL = { fontFamily: "var(--font-label)" } as const;
const BODY = { fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" } as const;

interface Props {
  sessionId: string;
  loginHref: string;
  /** 지우기가 끝났다. 손상된 기록을 통째로 치웠으면 null 이다. 뒤처리의 실패는 여기서 알리고 던지지 않는다. 던져도 runAfterDelete 가 받아 문구로 보인다 */
  onDeleted: (session: SessionSummary | null) => void | Promise<void>;
  /** 단추의 글자. 목록과 상세가 다르게 부른다 */
  label?: string;
}

/**
 * 손상된 기록 하나의 지우기(C9K-441). 목록의 "읽을 수 없는 기록"과, 목록용 요약은 멀쩡한데 본문이
 * 깨진 기록의 상세가 같이 쓴다. 두 번 눌러야 지운다. 되돌릴 수 없어서다.
 *
 * 서버의 지우기(DELETE)는 손상된 기록이면 원문, 리포트, 표현 후보, 진행 세션의 사본을 지우고 기록 키도
 * 지운다. 그래서 보통의 지우기와 달리 목록과 통계에서도 사라진다. 확인 문구가 그것을 알린다.
 */
export default function UnreadableDelete({ sessionId, loginHref, onDeleted, label = "이 기록 지우기" }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState<{ message: string; login: boolean } | null>(null);

  async function remove() {
    setDeleting(true);
    setProblem(null);
    let session: SessionSummary | null;
    try {
      session = await deleteHistory(sessionId);
    } catch (e) {
      setProblem({ message: messageFor(e), login: needsOwnerLogin(e) });
      setDeleting(false);
      return;
    }
    // 지우기는 끝났다. 뒤처리(onDeleted)가 던져도 지우기 오류 문구로 보이지 않게 try 밖에서 부른다(C9K-451)
    setConfirming(false);
    // 뒤처리가 던져도 처리되지 않은 rejection 으로 새지 않게 한다. 지우기는 끝났으니 그 사실과 함께 알린다(C9K-452)
    const failed = await runAfterDelete(() => onDeleted(session));
    if (failed !== null) setProblem({ message: failed, login: false });
    setDeleting(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {confirming ? (
        <>
          <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
            이 기록과 딸린 대화 원문, 종료 리포트, 표현 후보를 모두 지웁니다. 승인했지만 아직 파일로 옮기지 않은
            표현 후보도 함께 지워집니다. 이미 파일로 옮긴 표현은 남습니다. 기록이 손상돼 있어 목록과 통계에서도
            사라집니다. 되돌릴 수 없습니다.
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
        </>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="self-start text-meta text-[var(--text-muted)] underline underline-offset-4"
          style={LABEL}
        >
          {label}
        </button>
      )}
      {problem ? (
        <p role="alert" className="text-body leading-relaxed text-[var(--text-muted)]">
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
