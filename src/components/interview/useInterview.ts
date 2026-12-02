"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { parseSseStream } from "@/lib/sse";
import type { InterviewErrorCode } from "@interview-domain/ErrorCode";
import type { ClosingReport } from "@interview-domain/interview/ClosingReport";
import {
  ApiError,
  createSession,
  needsOwnerLogin,
  messageFor,
  parseTurnsRemaining,
  sendMessage,
  type ChatMessage,
} from "@/lib/interviewApi";
import {
  browserSessionStorage,
  clearSavedInterview,
  isClosingReport,
  parseSavedInterview,
  readSavedRaw,
  readSavedTurns,
  saveInterview,
  saveTurns,
  type SavedInterview,
} from "@/lib/savedInterview";

export type InterviewPhase = "entry" | "chat" | "ended";

// 저장소를 바꾸는 쪽은 이 훅뿐이고, 바꾼 직후 항상 setState 로 다시 렌더된다.
// 렌더마다 getSnapshot 을 다시 읽으므로 따로 알릴 필요가 없다.
const subscribeNothing = () => () => {};
const getSavedSnapshot = () => readSavedRaw(browserSessionStorage());
// 정적 HTML(output:'export')에는 저장분이 없다. 하이드레이션은 null(진입 화면)로 맞추고
// 직후 클라이언트 스냅샷으로 다시 렌더된다.
const getServerSavedSnapshot = () => null;
const getTurnsSnapshot = () => readSavedTurns(browserSessionStorage());

export interface UseInterview {
  phase: InterviewPhase;
  messages: ChatMessage[];
  streaming: boolean;
  /** 안내 — 인증이 없어 막힌 정상 경로. 에러가 아니다. */
  notice: string | null;
  /**
   * 방금 보낸 답이 owner 쿠키가 없어 막혔다(만료 포함). 화면이 안내 옆에 로그인 링크를 단다.
   * 진입 화면은 열릴 때 미리 확인하지만, 대화 도중에 쿠키가 만료되면 여기서만 알 수 있다.
   */
  loginRequired: boolean;
  error: string | null;
  /**
   * 진입 화면에서 첫 답변을 보낸다. 성공하면 채팅으로 전환된다.
   * 서버가 답변을 받았으면 true, 받기 전에 막혔으면 false — 호출부가 입력을 되돌릴 근거다.
   */
  start: (questionId: string | undefined, answer: string) => Promise<boolean>;
  /** 채팅에서 이어지는 답변. 반환값의 뜻은 start 와 같다. */
  send: (answer: string) => Promise<boolean>;
  /** 남은 답변 횟수. null 이면 모름(owner, 또는 초대 검증과 답변 응답이 아직 없음)이라 숨긴다. */
  turnsRemaining: number | null;
  /** 초대 검증 응답의 남은 횟수를 저장하고 바로 화면에 반영한다. */
  rememberTurns: (turns: number) => void;
  /** 닫힌 면접의 종료 리포트. 닫히지 않았거나 리포트를 만들지 못했으면 null */
  report: ClosingReport | null;
  /**
   * 방금 끝난 면접을 서버가 세션 기록으로 남기지 못했다. 이 탭에서 끝난 면접에만 뜻이 있고,
   * 새로고침하면 false 로 돌아간다(저장분에 싣지 않는다).
   */
  recordFailed: boolean;
}

export interface UseInterviewOptions {
  /**
   * 주소가 정한 질문의 문장(/interview?q=<질문 id>). 있으면, 이 탭에 저장된 대화가 다른
   * 질문에서 시작한 것일 때 이어 가지 않고 이 질문의 진입 화면을 보여 준다. 저장분은
   * 지우지 않는다. 새 면접을 시작하면 그때 덮인다.
   */
  seedText?: string;
}

export function useInterview(options: UseInterviewOptions = {}): UseInterview {
  const { seedText } = options;
  const raw = useSyncExternalStore(subscribeNothing, getSavedSnapshot, getServerSavedSnapshot);
  const restored = useMemo(() => {
    const saved = parseSavedInterview(raw);
    if (saved && seedText !== undefined && saved.messages[0]?.content !== seedText) return null;
    return saved;
  }, [raw, seedText]);
  // 새로고침 뒤에도 마지막으로 받은 횟수를 보여 준다. 대화 저장분과 같은 방식으로 읽는다.
  const savedTurns = useSyncExternalStore(subscribeNothing, getTurnsSnapshot, getServerSavedSnapshot);
  // 이 마운트에서 start/send 가 한 번이라도 돌았는가. 돌기 전에는 저장분이 화면의 주인이다.
  const [touched, setTouched] = useState(false);

  const [phase, setPhase] = useState<InterviewPhase>("entry");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turnsRemaining, setTurnsRemaining] = useState<number | null>(null);
  const [report, setReport] = useState<ClosingReport | null>(null);
  const [recordFailed, setRecordFailed] = useState(false);

  // 서버에 확정된 대화(세션 id + 끝난 턴들). 스트리밍 중 부분 텍스트는 담지 않는다.
  const conversation = useRef<SavedInterview | null>(null);
  // 스트리밍 중 재진입 가드 — state는 클로저에 stale하게 갇히므로 ref로 동기 판정
  const inFlight = useRef(false);

  // 깨졌거나 모양이 다른 저장분은 무시하고 지운다. 렌더 중(getSnapshot)에는 지울 수 없다.
  useEffect(() => {
    const storage = browserSessionStorage();
    if (parseSavedInterview(readSavedRaw(storage)) === null) clearSavedInterview(storage);
  }, []);

  // 저장만 하면 다시 렌더되지 않는다(구독 없음, subscribeNothing). state 도 같이 바꾼다.
  const rememberTurns = useCallback((turns: number) => {
    saveTurns(browserSessionStorage(), turns);
    setTurnsRemaining(turns);
  }, []);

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
      // 남기면 화면이 고장 난 것처럼 보인다. 낙관적으로 넣은 두 말풍선(내 답변, 빈 응답)을
      // 되돌린다. 내 답변은 호출부가 입력창으로 돌려놓으므로 말풍선에 남기면 두 번 보인다.
      setMessages((prev) => prev.slice(0, -2));
      throw e;
    }
    // 서버가 이번 답변의 턴을 차감했을 때만 실린다(workers rate-limit 미들웨어). 없으면
    // owner 이거나 환불된 턴이라 마지막 값을 그대로 둔다. 스트림이 뒤에서 깨져도 차감은 끝났다.
    const turns = parseTurnsRemaining(res.headers.get("x-turns-remaining"));
    if (turns !== null) {
      saveTurns(browserSessionStorage(), turns);
      setTurnsRemaining(turns);
    }
    if (!res.body) throw new Error("응답 본문이 없습니다");
    let reply = "";
    await parseSseStream(res.body, {
      onText: (text) => {
        reply += text;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          next[next.length - 1] = { role: "assistant", content: last.content + text };
          return next;
        });
      },
      onFinish: (frame) => {
        inFlight.current = false;
        setStreaming(false);
        // 턴이 끝났으니 확정 대화에 이번 턴을 얹어 저장한다. setMessages 업데이터는
        // 순수해야 하므로(StrictMode 가 두 번 부른다) 저장은 여기서 한다.
        const ended = frame.ended === true;
        const closing = ended && isClosingReport(frame.report) ? frame.report : null;
        const c = conversation.current;
        if (c) {
          const nextMessages: ChatMessage[] = [
            ...c.messages,
            { role: "user", content: answer },
            { role: "assistant", content: reply },
          ];
          conversation.current = ended
            ? { sessionId: c.sessionId, messages: nextMessages, ended: true, report: closing }
            : { sessionId: c.sessionId, messages: nextMessages };
          saveInterview(browserSessionStorage(), conversation.current);
        }
        if (ended) {
          setReport(closing);
          // 서버가 명시적으로 false 를 보냈을 때만 실패로 본다. 필드가 없는 응답
          // (예전 워커, 오늘의 질문)을 실패로 읽지 않는다
          setRecordFailed(frame.recorded === false);
          setPhase("ended");
        }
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
      if (inFlight.current || !answer.trim()) return false;
      setTouched(true);
      inFlight.current = true;
      setNotice(null);
      setLoginRequired(false);
      setError(null);
      setStreaming(true);
      try {
        // 세션을 먼저 열어 서버가 확정한 질문을 받는다. 화면에 떠 있던 질문이
        // 아니라 이 값이 첫 이력이 된다 — 클라이언트 사본이 낡았을 수 있다.
        const session = await createSession(questionId);
        conversation.current = { sessionId: session.sessionId, messages: session.messages };
        saveInterview(browserSessionStorage(), conversation.current);
        setMessages(session.messages);
        setPhase("chat");
        await stream(session.sessionId, answer);
        return true;
      } catch (e) {
        inFlight.current = false;
        setStreaming(false);
        // 인증 부재는 실패가 아니라 안내다. 진입 화면에 머문다.
        if (needsOwnerLogin(e)) {
          setLoginRequired(true);
          setNotice(messageFor(e));
          return false;
        }
        setError(messageFor(e));
        return false;
      }
    },
    [stream],
  );

  const send = useCallback(
    async (answer: string) => {
      // 시작 판정: conversation 이 아직 비어 있고 저장분이 있으면 복원분을 채택한다.
      const adopt = conversation.current === null && restored !== null && !touched;
      const current = conversation.current ?? (adopt ? restored : null);
      const id = current?.sessionId ?? null;
      // 닫힌 면접에는 더 보내지 않는다. 서버도 SESSION_ENDED(409)로 거절한다
      if (!id || current?.ended || inFlight.current || !answer.trim()) return false;
      inFlight.current = true;
      if (adopt) {
        conversation.current = restored;
        setMessages(restored.messages);
        setPhase("chat");
      }
      setTouched(true);
      setError(null);
      setLoginRequired(false);
      setStreaming(true);
      try {
        await stream(id, answer);
        return true;
      } catch (e) {
        inFlight.current = false;
        setStreaming(false);
        // 대화 도중에 owner 쿠키가 만료됐다(하루). 대화는 그대로 두고 로그인만 안내한다.
        // 쓴 답은 호출부가 입력창에 돌려놓고, 대화는 탭 저장분에 남아 있어 돌아오면 이어진다
        if (needsOwnerLogin(e)) {
          setLoginRequired(true);
          setNotice(messageFor(e));
          return false;
        }
        if (e instanceof ApiError && e.code === ("SESSION_ENDED" satisfies InterviewErrorCode)) {
          // 다른 탭에서 먼저 닫혔다. 이 탭에는 리포트가 없으니 null 로 닫는다
          const c = conversation.current;
          if (c) {
            conversation.current = { sessionId: c.sessionId, messages: c.messages, ended: true, report: null };
            saveInterview(browserSessionStorage(), conversation.current);
            setMessages(c.messages); // 거절된 이번 답변 말풍선을 걷어낸다
          }
          setReport(null);
          setPhase("ended");
          setNotice(messageFor(e));
          return false;
        }
        if (
          e instanceof ApiError &&
          (e.code === ("SESSION_NOT_FOUND" satisfies InterviewErrorCode) ||
            e.code === ("SESSION_FORBIDDEN" satisfies InterviewErrorCode))
        ) {
          // 서버 세션이 사라졌다(KV TTL 3600초 만료 또는 다른 키). 이어갈 수 없으니 저장분을 버리고 진입 화면으로.
          clearSavedInterview(browserSessionStorage());
          conversation.current = null;
          setMessages([]);
          setPhase("entry");
          setNotice(messageFor(e));
          return false;
        }
        setError(messageFor(e));
        return false;
      }
    },
    [stream, restored, touched],
  );

  return {
    phase: touched ? phase : restored ? (restored.ended ? "ended" : "chat") : "entry",
    messages: touched ? messages : restored ? restored.messages : [],
    streaming,
    notice,
    loginRequired,
    error,
    start,
    send,
    turnsRemaining: turnsRemaining ?? savedTurns,
    rememberTurns,
    report: touched ? report : (restored?.report ?? null),
    recordFailed: touched ? recordFailed : false,
  };
}
