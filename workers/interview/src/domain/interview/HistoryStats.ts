import { drillDate } from "../drill/Drill";
import type { CandidateCounts } from "./Candidate";
import { displayTopic, type Topic } from "./SessionRecord";

/**
 * 통계가 세션 하나에서 보는 것. 세션 기록과 목록 요약이 모두 이 모양을 갖는다.
 * topic 은 저장된 값일 수도 있어 문자열로 받고, 셀 때 displayTopic 을 거친다
 */
export interface Counted {
  startedAt: string;
  topic: string;
}

/**
 * 면접 통계 (C9K-418 결정 6). 주별 세션 수, 질문 주제별 분포, 후보 가운데 승인된 비율.
 * 점수나 등급 같은 평가 숫자는 넣지 않는다.
 *
 * 지운 세션도 센다. 지우는 대상은 원문과 리포트이고 "그 주에 면접을 했다"는 사실은 남는다.
 */
export interface WeekCount {
  /** 그 주 월요일의 날짜. YYYY-MM-DD, Asia/Seoul */
  weekStart: string;
  count: number;
}

export interface TopicCount {
  topic: Topic;
  count: number;
}

export interface HistoryStats {
  total: number;
  /** 오래된 주가 앞이다. 세션이 없는 주도 0 으로 들어 있다 */
  weekly: WeekCount[];
  /** 많은 주제가 앞이다. 세션이 없는 주제는 없다 */
  topics: TopicCount[];
  /**
   * 표현 후보의 상태별 건수(조각 7b). 승인 비율은 approved / total 이다. 화면이 비율과 함께 건수를
   * 보여 준다. 후보 목록을 읽지 못했으면 null 이고, 이 필드가 없는 응답(예전 워커)도 있을 수 있다
   */
  candidates?: CandidateCounts | null;
}

const DAY_MS = 86_400_000;

/** YYYY-MM-DD 를 UTC 자정의 ms 로. 달력 계산에만 쓰고 시각의 뜻은 없다 */
function dayMs(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

function dateOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** 그 시각이 속한 주의 월요일(Asia/Seoul 달력). 날짜 계산은 drillDate 한곳을 거친다 */
export function weekStartOf(at: Date): string {
  const ms = dayMs(drillDate(at));
  const sinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return dateOf(ms - sinceMonday * DAY_MS);
}

/** 이번 주를 끝으로 하는 최근 `weeks` 주의 세션 수 */
export function weeklyCounts(records: readonly Counted[], now: Date, weeks = 12): WeekCount[] {
  const last = dayMs(weekStartOf(now));
  const counts = new Map<string, number>();
  for (const record of records) {
    const week = weekStartOf(new Date(record.startedAt));
    counts.set(week, (counts.get(week) ?? 0) + 1);
  }
  const result: WeekCount[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const weekStart = dateOf(last - i * 7 * DAY_MS);
    result.push({ weekStart, count: counts.get(weekStart) ?? 0 });
  }
  return result;
}

export function topicCounts(records: readonly Counted[]): TopicCount[] {
  const counts = new Map<Topic, number>();
  for (const record of records) {
    const topic = displayTopic(record.topic);
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return [...counts]
    .map(([topic, count]) => ({ topic, count }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));
}

export function historyStats(records: readonly Counted[], now: Date): HistoryStats {
  return { total: records.length, weekly: weeklyCounts(records, now), topics: topicCounts(records) };
}
