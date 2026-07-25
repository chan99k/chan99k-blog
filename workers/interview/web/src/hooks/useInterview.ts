import { useState, useCallback, useRef } from "react";
import { sendMessage, ApiError } from "../api/client";
import { parseSseStream } from "../api/sse";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
export interface UseInterview {
  messages: ChatMessage[];
  streaming: boolean;
  error: string | null;
  send: (content: string) => Promise<void>;
}

export function useInterview(sessionId: string): UseInterview {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 스트리밍 중 재진입 가드 — state는 클로저에 stale하게 갇히므로 ref로 동기 판정
  const inFlight = useRef(false);

  const send = useCallback(
    async (content: string) => {
      if (inFlight.current) return; // 진행 중이면 중복 전송 무시
      inFlight.current = true;
      setError(null);
      setStreaming(true);
      // 사용자 메시지 + 어시스턴트 빈 말풍선을 미리 추가
      setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: "" }]);
      try {
        const res = await sendMessage(sessionId, content);
        if (!res.body) throw new Error("응답 본문이 없습니다");
        await parseSseStream(res.body, {
          onText: (text) =>
            setMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = {
                role: "assistant",
                content: next[next.length - 1].content + text,
              };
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
      } catch (e) {
        inFlight.current = false;
        const message = e instanceof ApiError ? mapError(e) : "전송 중 오류가 발생했습니다";
        setError(message);
        setStreaming(false);
      }
    },
    [sessionId],
  );

  return { messages, streaming, error, send };
}

// 워커 에러 코드 → 사용자 문구 (스펙 에러 처리 표)
export function mapError(e: ApiError): string {
  switch (e.code) {
    case "TOKEN_LIMIT":
      return "입력이 너무 깁니다. 더 짧게 작성해 주세요.";
    case "RATE_LIMIT":
      return "요청이 많습니다. 잠시 후 다시 시도해 주세요.";
    case "SESSION_FORBIDDEN":
      return "세션이 만료되었습니다. 키를 다시 입력해 주세요.";
    case "BUDGET_EXCEEDED":
      return "현재 체험이 마감되었습니다.";
    default:
      return e.message || "오류가 발생했습니다.";
  }
}
