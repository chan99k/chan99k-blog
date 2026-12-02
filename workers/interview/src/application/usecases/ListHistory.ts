import { historyStats, type HistoryStats } from "../../domain/interview/HistoryStats";
import { newestFirst, summarize, type SessionSummary } from "../../domain/interview/SessionRecord";
import type { SessionRecordStore } from "../ports";

export interface ListHistoryResult {
  /** 최근에 시작한 면접이 앞이다. 지운 세션도 들어 있다(deletedAt 으로 구분) */
  sessions: SessionSummary[];
  stats: HistoryStats;
}

/** 지난 면접의 목록과 통계. 둘 다 같은 세션 기록에서 나오므로 한 번에 읽는다 */
export async function listHistory(
  deps: { records: SessionRecordStore },
  input: { keyId: string; now: Date },
): Promise<ListHistoryResult> {
  const records = await deps.records.listRecords(input.keyId);
  return {
    sessions: newestFirst(records).map(summarize),
    stats: historyStats(records, input.now),
  };
}
