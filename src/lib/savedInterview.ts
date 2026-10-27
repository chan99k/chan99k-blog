import { parseTurnsRemaining, type ChatMessage } from "@/lib/interviewApi";
import type { ClosingReport } from "@interview-domain/interview/ClosingReport";

/**
 * 탭 단위로 면접 진행 상태를 보존하는 순수 모듈. React 를 모른다 — 훅 쪽(useInterview.ts)에서
 * useSyncExternalStore 의 getSnapshot 으로 렌더마다 읽는다(구독 없음). sessionStorage 는 탭이
 * 닫히면 사라지므로 "새로고침해도 이어진다 / 새로 연 탭(복제 제외)이면 새로 시작한다"를
 * 그대로 만족한다. 탭 복제는 sessionStorage 를 그대로 복사하므로 이 전제에서 빠진다.
 */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SavedInterview {
  sessionId: string;
  messages: ChatMessage[];
  /** 면접이 닫혔으면 true. 닫히지 않은 저장분에는 키 자체가 없다 */
  ended?: true;
  /** ended 일 때만 있다. 리포트를 만들지 못했으면 null */
  report?: ClosingReport | null;
}

export const SAVED_INTERVIEW_KEY = "interview:session";

/**
 * 남은 답변 횟수. 대화 기록과 따로 둔다. 횟수는 초대 키에 딸린 값이고 서버 세션(1시간)에
 * 딸린 값이 아니라서, 세션 만료로 대화를 지울 때 같이 지우지 않는다.
 */
export const SAVED_TURNS_KEY = "interview:turns-remaining";

/**
 * window.sessionStorage 접근. 저장소가 차단된 환경(일부 프라이빗 모드)에서 접근 자체가
 * SecurityError 를 던질 수 있고, SSG 산출물이라 window 가 없는 곳(서버)도 있다 — 둘 다 null.
 */
export function browserSessionStorage(): StorageLike | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * useSyncExternalStore 의 getSnapshot 에서 불린다 — 부수효과 없이 읽기만 한다.
 * 문자열(원시값)을 그대로 돌려주므로 Object.is 비교가 값 비교가 되어 별도 캐시가 필요 없다.
 */
export function readSavedRaw(storage: StorageLike | null): string | null {
  try {
    return storage?.getItem(SAVED_INTERVIEW_KEY) ?? null;
  } catch {
    return null;
  }
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (v.role === "user" || v.role === "assistant") && typeof v.content === "string";
}

/** isChatMessage 와 같은 모양. 저장분 검증과 finish 프레임 검증이 같이 쓴다 */
export function isClosingReport(value: unknown): value is ClosingReport {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.summary === "string" &&
    typeof v.strengths === "string" &&
    typeof v.weaknesses === "string" &&
    typeof v.next === "string"
  );
}

/** 모양이 다르면 전부 null — 저장소가 깨져 있어도 화면은 지금처럼(진입 화면으로) 동작한다. */
export function parseSavedInterview(raw: string | null): SavedInterview | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.sessionId !== "string" || v.sessionId === "") return null;
  if (!Array.isArray(v.messages) || !v.messages.every(isChatMessage)) return null;
  const messages = (v.messages as ChatMessage[]).map((m) => ({ role: m.role, content: m.content }));
  if (v.ended === undefined) return { sessionId: v.sessionId, messages };
  if (v.ended !== true) return null;
  if (v.report === null) return { sessionId: v.sessionId, messages, ended: true, report: null };
  if (isClosingReport(v.report)) {
    const { summary, strengths, weaknesses, next } = v.report;
    return { sessionId: v.sessionId, messages, ended: true, report: { summary, strengths, weaknesses, next } };
  }
  return null;
}

export function saveInterview(storage: StorageLike | null, saved: SavedInterview): void {
  try {
    storage?.setItem(
      SAVED_INTERVIEW_KEY,
      JSON.stringify(
        saved.ended === true
          ? { sessionId: saved.sessionId, messages: saved.messages, ended: true, report: saved.report ?? null }
          : { sessionId: saved.sessionId, messages: saved.messages },
      ),
    );
  } catch {
    // QuotaExceeded, SecurityError 등 — 저장 실패는 화면 동작을 막지 않는다
  }
}

export function clearSavedInterview(storage: StorageLike | null): void {
  try {
    storage?.removeItem(SAVED_INTERVIEW_KEY);
  } catch {
    // 위와 같은 이유로 삼킨다
  }
}

/** getSnapshot 에서 불린다. 부수효과 없이 읽고, 숫자(원시값)나 null 을 돌려준다. */
export function readSavedTurns(storage: StorageLike | null): number | null {
  try {
    return parseTurnsRemaining(storage?.getItem(SAVED_TURNS_KEY) ?? null);
  } catch {
    return null;
  }
}

export function saveTurns(storage: StorageLike | null, turns: number): void {
  try {
    storage?.setItem(SAVED_TURNS_KEY, String(turns));
  } catch {
    // 저장 실패는 화면 동작을 막지 않는다
  }
}
