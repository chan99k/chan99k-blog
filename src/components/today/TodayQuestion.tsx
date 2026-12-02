"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import Chat from "@/components/interview/Chat";
import Composer from "@/components/interview/Composer";
import { loginHref } from "@/lib/interviewTarget";
import { useTodayQuestion } from "./useTodayQuestion";

const OVER_TEXT = {
  closed: "오늘의 질문은 여기까지입니다. 내일 다시 만나요.",
  gone: "이 날의 질문은 지나갔습니다. 내일 다시 만나요.",
};

interface Props {
  /** YYYY-MM-DD, 서울 기준. /interview?q= 에서 온다(interviewTarget.ts) */
  date: string;
  /** 아직 안 열린 날을 직접 열 수 있는지 가른다 */
  isToday: boolean;
}

/**
 * 오늘의 질문 화면. 면접 화면(/interview)이 주소의 ?q= 가 날짜일 때 그린다.
 * 날짜 계산은 워커 도메인의 drillDate 를 쓰는 interviewTarget 이 맡는다. cron 과 화면이
 * 다른 날을 보면 안 된다.
 */
export default function TodayQuestion({ date, isToday }: Props) {

  const [answer, setAnswer] = useState("");
  const { phase, drill, messages, streaming, notice, error, send, openToday } = useTodayQuestion(
    date,
    isToday,
  );

  const submit = useCallback(() => {
    const content = answer.trim();
    if (!content) return;
    setAnswer("");
    void send(content);
  }, [answer, send]);

  const appendTranscript = useCallback(
    (text: string) => setAnswer((prev) => (prev.trim() ? `${prev.trimEnd()} ${text}` : text)),
    [],
  );

  return (
    <section className="flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col">
        <header className="mb-8">
          <h1 className="text-post font-bold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-heading)" }}>오늘의 질문</h1>
          <p className="mt-1 text-meta text-[var(--text-muted)]" style={{ fontFamily: "var(--font-label)" }}>
            {date}
            {drill ? (
              <>
                {" / "}
                <Link href={`/blog/${drill.postSlug}`} className="underline underline-offset-4">
                  오늘의 글 다시 읽기
                </Link>
              </>
            ) : null}
          </p>
        </header>

        {phase === "loading" ? (
          <p className="text-body text-[var(--text-muted)]">불러오는 중입니다…</p>
        ) : null}

        {phase === "login" ? (
          <p className="text-body leading-relaxed text-[var(--text-secondary)]">
            소유자 로그인이 필요합니다.{" "}
            {/* 로그인 뒤 이 날짜의 질문으로 돌아온다. Link 가 아니라 a 다. /admin 은 워커 경로다 */}
            <a href={loginHref(`/interview?q=${date}`)} className="underline underline-offset-4">
              로그인하러 가기
            </a>
          </p>
        ) : null}

        {phase === "failed" && process.env.NODE_ENV === "development" ? (
          // 로컬 연습 서버(workers/interview/local/adapters.ts unsupportedDrillStore)는
          // 오늘의 질문 저장소를 아예 갖고 있지 않다 — 그래서 여기서만 나는 실패를
          // "오류"가 아니라 "이 환경의 한계"로 보여준다. 배포본의 일반 오류 문구는
          // 그대로 둔다(개발 전용 분기).
          <p className="text-body leading-relaxed text-[var(--text-secondary)]">
            오늘의 질문은 배포된 사이트에서 매일 한 문제씩 열립니다. 로컬 연습 서버에는
            질문 저장소가 없어 여기서는 볼 수 없습니다.{" "}
            <Link href="/interview" className="underline underline-offset-4">
              면접 연습으로 가기
            </Link>
          </p>
        ) : null}

        {phase === "closedDay" ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-body leading-relaxed text-[var(--text-secondary)]">
              오늘의 질문이 아직 열리지 않았습니다. 아침 알림이 오지 않았다면 직접 열 수 있습니다.
            </p>
            <button
              type="button"
              onClick={() => void openToday()}
              className="rounded-pill bg-[var(--accent)] px-5 py-2 text-white"
            >
              오늘의 질문 열기
            </button>
          </div>
        ) : null}

        {phase === "chat" || phase === "over" ? (
          <div className="flex-1 pb-6">
            <Chat messages={messages} streaming={streaming} />
          </div>
        ) : null}

        {phase === "over" ? (
          <p role="status" className="text-body leading-relaxed text-[var(--text-secondary)]">
            {drill?.status === "missed" || drill?.status === "abandoned" ? OVER_TEXT.gone : OVER_TEXT.closed}
          </p>
        ) : null}

        {phase === "chat" ? (
          <div className="sticky bottom-4">
            <Composer
              value={answer}
              onChange={setAnswer}
              onSubmit={submit}
              disabled={streaming}
              placeholder={streaming ? "면접관이 답하는 중입니다…" : "말하거나 입력해서 답하세요…"}
              dictation={{ onTranscript: appendTranscript }}
            />
          </div>
        ) : null}

        {notice ? (
          <p role="status" className="mt-4 text-center text-body text-[var(--text-secondary)]">
            {notice}
          </p>
        ) : null}
        {error && !(phase === "failed" && process.env.NODE_ENV === "development") ? (
          <p role="alert" className="mt-4 text-center text-body text-[var(--text-muted)]">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
