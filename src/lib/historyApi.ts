import type { HistoryStats } from "@interview-domain/interview/HistoryStats";
import type { DrillDayRecord } from "@interview-domain/drill/DrillDayRecord";
import type {
  SessionSummary,
  StoredReport,
  Topic,
} from "@interview-domain/interview/SessionRecord";
import { throwFromResponse, type ChatMessage } from "./interviewApi";

/**
 * 면접 기록 API 클라이언트 (ADR-045 결정 10). 서버 쪽 라우트는
 * workers/interview/src/interfaces/http/routes/history.ts 다. 모두 owner 전용이고,
 * 초대 링크의 쿠키로는 403 이 온다.
 */
const HISTORY_API = "/api/admin/interview/history";

export type { HistoryStats, DrillDayRecord, SessionSummary, Topic };

export interface HistoryList {
  /** 목록의 question 은 100글자에서 잘려 있을 수 있다. 온전한 문장은 상세의 대화에 있다 */
  sessions: SessionSummary[];
  stats: HistoryStats;
}

export interface HistoryDetail {
  session: SessionSummary;
  /** 지웠으면 null */
  messages: ChatMessage[] | null;
  /** 만들지 못했거나 지웠으면 null */
  report: StoredReport | null;
  /** 표현 후보와 처리 결과. 조각 7b 가 채운다. 지금은 항상 비어 있다 */
  candidates: unknown[];
  /** 저장된 값이 손상돼 읽지 못한 구획. 그 구획은 null 로 온다. 예전 워커의 응답에는 없을 수 있다 */
  unreadable?: ("transcript" | "report")[];
  /** 저장소가 실패해 지금 내주지 못한 구획. 값은 멀쩡할 수 있다. 다시 시도하면 된다 */
  unavailable?: ("transcript" | "report")[];
}

export async function listHistory(): Promise<HistoryList> {
  const res = await fetch(HISTORY_API, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function listDrillDays(): Promise<DrillDayRecord[]> {
  const res = await fetch(`${HISTORY_API}/drills`, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { records: DrillDayRecord[] }).records;
}

export async function readHistory(sessionId: string): Promise<HistoryDetail> {
  const res = await fetch(`${HISTORY_API}/${encodeURIComponent(sessionId)}`, {
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 그 세션의 대화 원문과 종료 리포트를 지운다. 지운 뒤의 요약을 돌려준다 */
export async function deleteHistory(sessionId: string): Promise<SessionSummary> {
  const res = await fetch(`${HISTORY_API}/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { session: SessionSummary }).session;
}

/**
 * 지우기가 실패한 뒤 상세를 다시 읽는다. 지우기는 원문, 리포트 순서로 지우다 중간에 실패할 수 있어
 * 화면에 있던 원문이 이미 사라졌을 수 있다. 다시 읽은 모습으로 바꿔야 없는 원문을 보여 주지 않는다.
 * 다시 읽기도 실패하면 null 이다. 그때 화면은 있던 것을 그대로 두고 실패 안내만 한다
 */
export async function reloadAfterFailedDelete(sessionId: string): Promise<HistoryDetail | null> {
  return readHistory(sessionId).catch(() => null);
}

const TOPIC_LABELS: Record<Topic, string> = {
  spring: "Spring",
  kotlin: "Kotlin",
  java: "Java",
  infra: "인프라",
  design: "설계",
  unknown: "기타",
};

/**
 * 워커가 이 화면보다 새 판이면 모르는 주제가 올 수 있다(정적 자산은 브라우저에 캐시된다).
 * 그때는 "기타"로 보여 준다.
 */
export function topicLabel(topic: string): string {
  return Object.hasOwn(TOPIC_LABELS, topic) ? TOPIC_LABELS[topic as Topic] : TOPIC_LABELS.unknown;
}

const SEOUL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** ISO 시각을 서울 날짜(YYYY-MM-DD)로. 읽지 못하는 값은 그대로 돌려준다 */
export function seoulDay(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : SEOUL_DAY.format(at);
}

/** 주별 막대의 길이(0~100). 가장 많은 주가 100 이고, 전부 0 이면 모두 0 이다 */
export function barPercents(counts: readonly number[]): number[] {
  const max = Math.max(0, ...counts);
  return counts.map((n) => (max === 0 ? 0 : Math.round((n / max) * 100)));
}
