"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Drill } from "@interview-domain/drill/Drill";
import { enterDrill, openDrill, sendDrillTurn } from "@/lib/drillApi";
import { ApiError, messageFor, type ChatMessage } from "@/lib/interviewApi";
import { parseSseStream } from "@/lib/sse";

/**
 * loading   첫 조회 중
 * login     쿠키가 없거나 owner 가 아니다. /admin에서 로그인해야 한다
 * closedDay 아직 안 열린 오늘. 직접 열 수 있다(아침 알림이 실패한 날)
 * chat      답하는 중
 * over      끝났다. 입력을 숨기고 "내일 다시"를 보여준다
 * failed    그 밖의 실패. 문구만 보여준다
 */
export type TodayPhase = "loading" | "login" | "closedDay" | "chat" | "over" | "failed";

/** 화면이 대화를 여는 신호. 답이 아니라서 말풍선으로 그리지 않는다 */
const OPENER = "시작";

const withoutOpener = (messages: ChatMessage[]) =>
  messages[0]?.role === "user" && messages[0].content === OPENER ? messages.slice(1) : messages;

/** 이 오류가 나면 이 날의 질문은 더 이어갈 수 없다 */
const endsTheDay = (e: unknown) =>
  e instanceof ApiError && (e.code === "DRILL_NOT_OPEN" || e.code === "SESSION_NOT_FOUND");

export interface UseTodayQuestion {
  phase: TodayPhase;
  drill: Drill | null;
  messages: ChatMessage[];
  streaming: boolean;
  notice: string | null;
  error: string | null;
  send: (answer: string) => Promise<void>;
  openToday: () => Promise<void>;
}

export function useTodayQuestion(date: string, isToday: boolean): UseTodayQuestion {
  const [phase, setPhase] = useState<TodayPhase>("loading");
  const [drill, setDrill] = useState<Drill | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 스트리밍 중 재진입 가드. 개발 모드의 effect 두 번 실행에서 "시작"이 두 번 가는 것도 막는다
  const inFlight = useRef(false);

  const turn = useCallback(
    async (content: string, visible: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setError(null);
      setStreaming(true);
      setMessages((prev) => [
        ...prev,
        ...(visible ? [{ role: "user" as const, content }] : []),
        { role: "assistant" as const, content: "" },
      ]);
      const release = () => {
        inFlight.current = false;
        setStreaming(false);
      };
      try {
        const res = await sendDrillTurn(date, content, {
          onRetry: (attempt) => {
            if (attempt >= 2) setNotice("응답을 기다리는 중입니다. 잠시만요.");
          },
        });
        setNotice(null);
        if (!res.body) throw new Error("응답 본문이 없습니다");
        await parseSseStream(res.body, {
          onText: (text) =>
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              next[next.length - 1] = { role: "assistant", content: last.content + text };
              return next;
            }),
          onFinish: (frame) => {
            release();
            if (frame.done) setPhase("over");
          },
          onError: (message) => {
            release();
            setError(message);
          },
        });
      } catch (e) {
        release();
        setNotice(null);
        // 스트리밍 전에 막혔다. 낙관적으로 넣은 말풍선을 되돌린다
        setMessages((prev) => prev.slice(0, visible ? -2 : -1));
        if (endsTheDay(e)) setPhase("over");
        else setError(messageFor(e));
      }
    },
    [date],
  );

  const load = useCallback(async () => {
    try {
      const entered = await enterDrill(date);
      setDrill(entered.drill);
      if (entered.drill.status !== "open") {
        setPhase("over");
        return;
      }
      setMessages(withoutOpener(entered.messages));
      setPhase("chat");
      if (entered.messages.length === 0) await turn(OPENER, false);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setPhase("login");
      else if (e instanceof ApiError && e.code === "DRILL_NOT_FOUND" && isToday) setPhase("closedDay");
      else {
        setError(messageFor(e));
        setPhase("failed");
      }
    }
  }, [date, isToday, turn]);

  // 첫 조회는 한 번만. 두 번째 조회가 첫 턴 도중의 말풍선을 빈 이력으로 덮어쓰지 않게 한다
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void load();
  }, [load]);

  const openToday = useCallback(async () => {
    setPhase("loading");
    try {
      await openDrill();
      await load();
    } catch (e) {
      setError(messageFor(e));
      setPhase("failed");
    }
  }, [load]);

  const send = useCallback(
    async (answer: string) => {
      if (phase !== "chat" || !answer.trim()) return;
      await turn(answer, true);
    },
    [phase, turn],
  );

  return { phase, drill, messages, streaming, notice, error, send, openToday };
}
