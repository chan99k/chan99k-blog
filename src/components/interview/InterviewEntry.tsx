"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { InterviewQuestion } from "@interview-domain/interview/Question";
import {
  getServerSnapshot,
  getSnapshot,
  refreshQuestion,
  subscribe,
} from "@/lib/questionStore";
import { checkOwnerAccess } from "@/lib/interviewApi";
import { loginHref, TODAY_ALIAS } from "@/lib/interviewTarget";
import Chat from "./Chat";
import Composer from "./Composer";
import QuestionSpotlight from "./QuestionSpotlight";
import ResultCard from "./ResultCard";
import { useInterview } from "./useInterview";

interface Props {
  /** 주소(/interview?q=<질문 id>)가 정한 질문. 있으면 무작위로 뽑지 않고 이 질문을 고정한다 */
  pinned?: InterviewQuestion | null;
  /** 주소의 q 를 알아보지 못했다. 질문 선택 화면을 그대로 보여 주고 그 사실만 알린다 */
  unknownQuery?: boolean;
}

/**
 * owner 면접 화면(/interview). 질문을 고르고 첫 답을 보내면 같은 화면이 대화로 바뀐다.
 * 초대 링크 처리는 여기 없다. 초대 링크는 `/` 로 들어오고 면접 API 를 부를 수 없다(ADR-045 결정 1).
 */
export default function InterviewEntry({ pinned = null, unknownQuery = false }: Props) {
  // 서버 스냅샷은 null이라 정적 HTML에는 질문이 없고, 하이드레이션 직후
  // 클라이언트 스냅샷으로 채워진다. 새로고침마다 새 질문이 나오는 근거다.
  const picked = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const question = pinned ?? picked;
  const [answer, setAnswer] = useState("");
  // null 은 아직 모름이다. 확인이 끝나기 전에도 화면은 그린다. 확인이 실패하면(서버 오류)
  // 모름으로 남기고, 전송할 때 서버가 다시 판정한다.
  const [owner, setOwner] = useState<boolean | null>(null);
  const {
    phase,
    messages,
    streaming,
    notice,
    loginRequired,
    error,
    start,
    send,
    report,
    recordFailed,
  } = useInterview({ seedText: pinned?.text });

  useEffect(() => {
    let live = true;
    checkOwnerAccess()
      .then((ok) => {
        if (live) setOwner(ok);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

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

  // 로그인 뒤 지금 주소(?q= 포함)로 돌아온다
  const returnTo = pinned ? `/interview?q=${pinned.id}` : "/interview";

  return (
    <section
      className={
        isChat
          ? "flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]"
          : "flex flex-1 flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]"
      }
      style={{ background: isChat ? undefined : "var(--entry-veil)" }}
    >
      <h1 className="sr-only">면접 연습</h1>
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
              <ResultCard
                report={report}
                footer={
                  recordFailed ? (
                    "이 면접은 기록에 저장되지 않았습니다. 이 탭을 닫으면 대화가 사라집니다."
                  ) : (
                    <Link href="/interview/history" className="underline underline-offset-4">
                      지난 기록 보기
                    </Link>
                  )
                }
              />
            ) : (
              // 컴포저는 하단 고정 — 대화가 길어져도 입력 자리가 움직이지 않는다
              <div className="sticky bottom-4">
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
            <p
              className="mb-6 text-center text-meta text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all" }}
            >
              {unknownQuery ? "주소의 질문을 찾지 못해 다른 질문을 골랐습니다. " : null}
              {pinned ? (
                <>
                  이 질문으로 면접을 시작합니다.{" "}
                  <Link href="/interview" className="underline underline-offset-4">
                    다른 질문 고르기
                  </Link>
                </>
              ) : (
                <>
                  질문을 고르고 답을 보내면 면접이 시작됩니다.{" "}
                  <Link href={`/interview?q=${TODAY_ALIAS}`} className="underline underline-offset-4">
                    오늘의 질문으로 가기
                  </Link>
                </>
              )}
            </p>
            <QuestionSpotlight question={question} onRefresh={pinned ? undefined : refresh} />
            {owner === false ? (
              <p
                role="status"
                className="max-w-[34rem] text-center text-body leading-relaxed text-[var(--text-secondary)]"
                style={{ fontFamily: "var(--font-body)" }}
              >
                면접 연습은 소유자만 쓸 수 있습니다.{" "}
                {/* Link 가 아니라 a 다. /admin 은 정적 페이지가 아니라 워커 경로다 */}
                <a href={loginHref(returnTo)} className="underline underline-offset-4">
                  로그인하러 가기
                </a>
              </p>
            ) : (
              <Composer
                value={answer}
                onChange={setAnswer}
                onSubmit={submit}
                disabled={streaming}
              />
            )}
          </>
        )}

        {notice ? (
          <p
            role="status"
            className="mt-4 max-w-[34rem] self-center text-center text-body leading-relaxed text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {notice}
            {loginRequired ? (
              <>
                {" "}
                {/* 대화 도중 쿠키가 만료된 경우도 여기로 온다. 로그인 뒤 보던 주소로 돌아온다 */}
                <a href={loginHref(returnTo)} className="underline underline-offset-4">
                  로그인하러 가기
                </a>
              </>
            ) : null}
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
