import type { Drill } from "@interview-domain/drill/Drill";
import {
  throwFromResponse,
  withUpstreamRetry,
  type ChatMessage,
  type SendOptions,
} from "./interviewApi";

/**
 * 오늘의 질문 API 클라이언트. owner 전용이라 쿠키는 /admin에서 받은 것을 쓴다.
 * 화면은 /interview?q=<날짜> 다(/today 는 없어졌고 워커가 넘겨준다).
 * 경로 이름은 코드 용어(drill)를 쓰고, 화면 문구만 "오늘의 질문"이다.
 */
export interface EnteredDrill {
  drill: Drill;
  /** 면접관 메시지는 서버가 판정 꼬리를 벗겨서 준다 */
  messages: ChatMessage[];
}

/** 화면에 들어온다. pending이면 서버가 세션을 열고 open으로 바꾼다 */
export async function enterDrill(date: string): Promise<EnteredDrill> {
  const res = await fetch(`/api/admin/drill/${date}`, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 오늘의 질문을 직접 연다. 아침 알림이 실패한 날의 비상구다(E2) */
export async function openDrill(): Promise<{ drill: Drill; created: boolean }> {
  const res = await fetch("/api/admin/drill/open", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export function sendDrillTurn(
  date: string,
  content: string,
  options: SendOptions = {},
): Promise<Response> {
  return withUpstreamRetry(`/api/admin/drill/${date}/turn`, content, options);
}
