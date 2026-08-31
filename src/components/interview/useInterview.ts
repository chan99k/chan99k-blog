"use client";

import { useCallback, useRef, useState } from "react";
import { parseSseStream } from "@/lib/sse";
import {
  createSession,
  isUnauthorized,
  messageFor,
  sendMessage,
  type ChatMessage,
} from "@/lib/interviewApi";

export type InterviewPhase = "entry" | "chat";

export interface UseInterview {
  phase: InterviewPhase;
  messages: ChatMessage[];
  streaming: boolean;
  /** 안내 — 인증이 없어 막힌 정상 경로. 에러가 아니다. */
  notice: string | null;
  error: string | null;
  /** 진입 화면에서 첫 답변을 보낸다. 성공하면 채팅으로 전환된다. */
  start: (questionId: string | undefined, answer: string) => Promise<void>;
  /** 채팅에서 이어지는 답변 */
  send: (answer: string) => Promise<void>;
}

export function useInterview(): UseInterview {
  const [phase, setPhase] = useState<InterviewPhase>("entry");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sessionId = useRef<string | null>(null);
  // 스트리밍 중 재진입 가드 — state는 클로저에 stale하게 갇히므로 ref로 동기 판정
  const inFlight = useRef(false);

  const stream = useCallback(async (id: string, answer: string) => {
    setMessages((prev) => [
      ...prev,
      { role: "user", content: answer },
      { role: "assistant", content: "" },
    ]);
    let res: Response;
    try {
      res = await sendMessage(id, answer, {
        // 1회 실패는 조용히 넘긴다 — 대부분 여기서 풀리고, 매번 안내를 띄우면
        // 정상 동작까지 불안해 보인다. 그 뒤로는 멈춘 화면처럼 보이지 않게 알린다.
        onRetry: (attempt) => {
          if (attempt >= 2) setNotice("응답을 기다리는 중입니다. 잠시만요.");
        },
      });
      setNotice(null);
    } catch (e) {
      setNotice(null);
      // 스트리밍 전에 막힌 경우(토큰 상한·예산·한도) 비어 있는 답변 말풍선을
      // 남기면 화면이 고장 난 것처럼 보인다. 낙관적으로 넣은 것을 되돌린다.
      setMessages((prev) => prev.slice(0, -1));
      throw e;
    }
    if (!res.body) throw new Error("응답 본문이 없습니다");
    await parseSseStream(res.body, {
      onText: (text) =>
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          next[next.length - 1] = { role: "assistant", content: last.content + text };
          return next;
        }),
      onFinish: () => {
        inFlight.current = false;
        setStreaming(false);
      },
      onError: (message) => {
        inFlight.current = false;
        setError(message);
        setStreaming(false);
      },
    });
  }, []);

  const start = useCallback(
    async (questionId: string | undefined, answer: string) => {
      if (inFlight.current || !answer.trim()) return;
      inFlight.current = true;
      setNotice(null);
      setError(null);
      setStreaming(true);
      try {
        // 세션을 먼저 열어 서버가 확정한 질문을 받는다. 화면에 떠 있던 질문이
        // 아니라 이 값이 첫 이력이 된다 — 클라이언트 사본이 낡았을 수 있다.
        const session = await createSession(questionId);
        sessionId.current = session.sessionId;
        setMessages(session.messages);
        setPhase("chat");
        await stream(session.sessionId, answer);
      } catch (e) {
        inFlight.current = false;
        setStreaming(false);
        // 인증 부재는 실패가 아니라 안내다. 진입 화면에 머문다.
        if (isUnauthorized(e)) {
          setNotice(messageFor(e));
          return;
        }
        setError(messageFor(e));
      }
    },
    [stream],
  );

  const send = useCallback(
    async (answer: string) => {
      const id = sessionId.current;
      if (!id || inFlight.current || !answer.trim()) return;
      inFlight.current = true;
      setError(null);
      setStreaming(true);
      try {
        await stream(id, answer);
      } catch (e) {
        inFlight.current = false;
        setStreaming(false);
        setError(messageFor(e));
      }
    },
    [stream],
  );

  return { phase, messages, streaming, notice, error, start, send };
}
