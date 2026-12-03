import { addCounts, NO_CANDIDATES } from "../../domain/interview/Candidate";
import { historyStats, type HistoryStats } from "../../domain/interview/HistoryStats";
import { newestFirst, type SessionSummary } from "../../domain/interview/SessionRecord";
import type { CandidateStore, SessionRecordStore, SkippedRecord } from "../ports";

export interface ListHistoryResult {
  /** 최근에 시작한 면접이 앞이다. 지운 세션도 들어 있다(deletedAt 으로 구분) */
  sessions: SessionSummary[];
  stats: HistoryStats;
  /**
   * 목록에서 빠진 기록. 화면으로 보내는 값이 아니다. 라우트가 로그로 남긴다. 말없이 빼면
   * 목록과 통계의 건수가 줄어든 이유를 볼 방법이 없다
   */
  skipped: SkippedRecord[];
  /**
   * 손상돼 목록에서 빠진 기록의 세션 id. 화면이 "읽을 수 없는 기록 N건"과 지우기를 보여 주는
   * 데 쓴다. 지우기가 치울 수 있는 것(skipped 의 unreadable)만 든다. 모르는 판, 주인이 다른
   * 기록, 읽다가 실패한 기록은 넣지 않는다. 눌러도 지워지지 않거나, 일시적인 실패라서다
   */
  unreadable: string[];
}

/**
 * 지난 면접의 목록과 통계. 둘 다 저장소가 주는 목록용 요약에서 나온다. 기록을 하나씩
 * 읽지 않는다. 목록의 질문 문장은 잘려 있을 수 있고, 온전한 문장은 상세가 준다
 */
export async function listHistory(
  deps: { records: SessionRecordStore; candidates: CandidateStore },
  input: { keyId: string; now: Date },
): Promise<ListHistoryResult> {
  // 후보 목록을 읽지 못해도 목록과 나머지 통계는 내준다. 승인 비율만 비운다.
  // 읽지 못한 후보 문서는 승인 화면의 목록(ListReview)이 로그로 남긴다. 여기서는 세지 않는다
  const [{ summaries, skipped }, listing] = await Promise.all([
    deps.records.listSummaries(input.keyId),
    deps.candidates.list(input.keyId).catch(() => null),
  ]);
  const candidates = listing ? listing.summaries.map((s) => s.counts).reduce(addCounts, NO_CANDIDATES) : null;
  return {
    sessions: newestFirst(summaries),
    stats: { ...historyStats(summaries, input.now), candidates },
    skipped,
    unreadable: skipped.filter((s) => s.reason === "unreadable").map((s) => s.sessionId),
  };
}
