import { historyStats, type HistoryStats } from "../../domain/interview/HistoryStats";
import { newestFirst, type SessionSummary } from "../../domain/interview/SessionRecord";
import type { SessionRecordStore } from "../ports";

export interface ListHistoryResult {
  /** 최근에 시작한 면접이 앞이다. 지운 세션도 들어 있다(deletedAt 으로 구분) */
  sessions: SessionSummary[];
  stats: HistoryStats;
}

/**
 * 지난 면접의 목록과 통계. 둘 다 저장소가 주는 목록용 요약에서 나온다. 기록을 하나씩
 * 읽지 않는다. 목록의 질문 문장은 잘려 있을 수 있고, 온전한 문장은 상세가 준다
 */
export async function listHistory(
  deps: { records: SessionRecordStore },
  input: { keyId: string; now: Date },
): Promise<ListHistoryResult> {
  const summaries = await deps.records.listSummaries(input.keyId);
  return {
    sessions: newestFirst(summaries),
    stats: historyStats(summaries, input.now),
  };
}
