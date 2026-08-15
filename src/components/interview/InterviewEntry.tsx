"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import {
  getServerSnapshot,
  getSnapshot,
  refreshQuestion,
  subscribe,
} from "@/lib/questionStore";
import QuestionSpotlight from "./QuestionSpotlight";
import Composer from "./Composer";

const UNAUTHORIZED_NOTICE =
  "AI 면접 연습은 초대 링크로 열어야 이용할 수 있습니다. 이력서에 적힌 링크로 다시 들어와 주세요.";

export default function InterviewEntry() {
  // 서버 스냅샷은 null이라 정적 HTML에는 질문이 없고, 하이드레이션 직후
  // 클라이언트 스냅샷으로 채워진다. 새로고침마다 새 질문이 나오는 근거다.
  const question = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [answer, setAnswer] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(() => refreshQuestion(), []);

  const submit = useCallback(() => {
    if (!answer.trim()) return;
    // 5단계에서 세션 시작(POST /api/interview/sessions)으로 교체된다.
    // 인가 판정은 서버만 할 수 있으므로(세션 쿠키가 HttpOnly) 여기서
    // 미리 분기하지 않고, 응답 코드에 따라 채팅 전환/안내로 갈린다.
    setNotice(UNAUTHORIZED_NOTICE);
  }, [answer]);

  return (
    <section
      className="flex flex-1 flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-12 md:px-[var(--spacing-page)]"
      style={{ background: "var(--entry-veil)" }}
    >
      <div className="animate-fade-in flex w-full max-w-[640px] flex-col items-center">
        <QuestionSpotlight question={question} onRefresh={refresh} />

        <Composer
          value={answer}
          onChange={(next) => {
            setAnswer(next);
            if (notice) setNotice(null);
          }}
          onSubmit={submit}
        />

        {notice ? (
          <p
            role="status"
            className="mt-4 max-w-[34rem] text-center text-body leading-relaxed text-[var(--text-secondary)]"
            style={{ fontFamily: "var(--font-body)" }}
          >
            {notice}
          </p>
        ) : null}
      </div>
    </section>
  );
}
