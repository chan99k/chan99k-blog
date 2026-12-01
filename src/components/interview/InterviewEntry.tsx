"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  getServerSnapshot,
  getSnapshot,
  refreshQuestion,
  subscribe,
} from "@/lib/questionStore";
import { verifyInvite } from "@/lib/interviewApi";
import Chat from "./Chat";
import Composer from "./Composer";
import QuestionSpotlight from "./QuestionSpotlight";
import ResultCard from "./ResultCard";
import { useInterview } from "./useInterview";

export default function InterviewEntry() {
  // 서버 스냅샷은 null이라 정적 HTML에는 질문이 없고, 하이드레이션 직후
  // 클라이언트 스냅샷으로 채워진다. 새로고침마다 새 질문이 나오는 근거다.
  const question = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [answer, setAnswer] = useState("");
  const {
    phase,
    messages,
    streaming,
    notice,
    error,
    start,
    send,
    turnsRemaining,
    rememberTurns,
    report,
  } = useInterview();

  // 초대 링크는 첫 전송 전에 쿠키로 바뀌어 있어야 한다. 실패해도 화면은 그대로 두고
  // 전송 시점에 서버가 판정하게 둔다 — 여기서 막으면 안내 문구가 두 곳이 된다.
  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (!invite) return;
    verifyInvite(invite)
      .then(({ turnsRemaining }) => {
        // 새 초대 링크면 이 탭에 남은 이전 링크의 횟수를 덮는다. 첫 답변 전에도 보인다.
        if (turnsRemaining !== null) rememberTurns(turnsRemaining);
      })
      .catch(() => undefined)
      .finally(() => {
        // 링크에 토큰을 남겨 두면 스크린샷·공유로 새어 나간다.
        window.history.replaceState({}, "", window.location.pathname);
      });
  }, [rememberTurns]);

  const refresh = useCallback(() => refreshQuestion(), []);

  const submit = useCallback(() => {
    const content = answer.trim();
    if (!content) return;
    // 먼저 비워 중복 전송을 막고, 서버가 받기 전에 막혔으면(세션 만료, 인증 없음, 네트워크)
    // 쓴 글을 돌려놓는다. 그사이 새로 친 글이 있으면 덮지 않는다.
    setAnswer("");
    const sent = phase === "entry" ? start(question?.id, content) : send(content);
    void sent.then((accepted) => {
      if (!accepted) setAnswer((current) => current || content);
    });
  }, [answer, phase, question?.id, start, send]);

  const isChat = phase !== "entry";

  // 남은 답변 횟수. 진입 화면에서도 보여야 첫 답변 전에 한도를 안다.
  // 레이아웃 흔들림을 막기 위해 h-4 로 높이를 고정하고, 값이 없을 때는 내용만 비운다.
  const turnsLine = (
    <p
      className="mb-2 h-4 text-center text-meta text-[var(--text-muted)]"
      style={{ fontFamily: "var(--font-label)" }}
    >
      {turnsRemaining !== null ? `남은 답변 ${turnsRemaining}회` : null}
    </p>
  );

  return (
    <section
      className={
        isChat
          ? "flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]"
          : "flex flex-1 flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]"
      }
      style={{ background: isChat ? undefined : "var(--entry-veil)" }}
    >
      <h1 className="sr-only">chan99k의 AI 면접 연습</h1>
      <div
        className={
          isChat
            ? "mx-auto flex w-full max-w-[720px] flex-1 flex-col"
            : "animate-fade-in flex w-full max-w-[640px] flex-col items-center"
        }
      >
        {isChat ? (
          <>
            <div className="flex-1 pb-6">
              <Chat messages={messages} streaming={streaming} />
            </div>
            {phase === "ended" ? (
              <ResultCard report={report} />
            ) : (
              // 컴포저는 하단 고정 — 대화가 길어져도 입력 자리가 움직이지 않는다
              <div className="sticky bottom-4">
                {turnsLine}
                <Composer
                  value={answer}
                  onChange={setAnswer}
                  onSubmit={submit}
                  disabled={streaming}
                  placeholder={streaming ? "면접관이 답하는 중입니다…" : "답변을 입력하세요…"}
                />
              </div>
            )}
          </>
        ) : (
          <>
            {/* 포트폴리오 방문자가 첫 화면만 보고도 "면접 연습 + 블로그/프로젝트" 두 가지를
                한눈에 알도록 — 별도 랜딩 페이지 없이 진입 화면 안에 한 줄로 둔다 */}
            <p
              className="mb-6 text-center text-meta text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all" }}
            >
              chan99k의 블로그와 프로젝트를 학습한 AI 면접관입니다. 직접 질문해 보거나,{" "}
              {/* 폰에는 레일이 없어 메뉴 버튼으로 안내한다 */}
              <span className="md:hidden">왼쪽 위 메뉴에서 글과 프로젝트도 둘러보세요.</span>
              <span className="hidden md:inline">왼쪽 레일에서 글과 프로젝트도 둘러보세요.</span>
            </p>
            <QuestionSpotlight question={question} onRefresh={refresh} />
            {turnsLine}
            <Composer
              value={answer}
              onChange={setAnswer}
              onSubmit={submit}
              disabled={streaming}
            />
          </>
        )}

        {notice ? (
          <p
            role="status"
            className="mt-4 max-w-[34rem] self-center text-center text-body leading-relaxed text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {notice}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="mt-4 max-w-[34rem] self-center text-center text-body leading-relaxed text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
