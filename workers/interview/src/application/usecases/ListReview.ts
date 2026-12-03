import {
  candidateSetBelongsTo,
  isKnownCandidateSet,
  viewOf,
  type CandidateView,
} from "../../domain/interview/Candidate";
import { newestFirst, type SessionSummary } from "../../domain/interview/SessionRecord";
import type { CandidateStore, SessionRecordStore, SkippedRecord } from "../ports";

export interface ReviewGroup {
  sessionId: string;
  /** 그 세션의 기록 요약. 목록이 아직 기록을 못 봤으면(KV list 의 지연) null 이다 */
  session: SessionSummary | null;
  /** 그 세션의 대기 중인 후보만 */
  candidates: CandidateView[];
}

export interface ListReviewResult {
  /** 대기 중인 후보가 있는 세션. 최근 면접이 앞이다 */
  pending: ReviewGroup[];
  /** 대화 원문이 남아 있고 아직 후보를 뽑지 않은 세션. 최근 면접이 앞이다 */
  unclassified: SessionSummary[];
  /** 읽지 못해 뺀 후보 문서. 화면으로 보내지 않고 라우트가 로그로 남긴다 */
  skipped: SkippedRecord[];
}

/**
 * 승인 화면의 목록 (`/interview/review`, C9K-400 결정 9).
 *
 * 지금 화면이 다루는 것은 면접 표현 후보 하나다. 질문 후보, FAQ 로 올리기, 피할 표현 사전 후보는
 * 그 데이터를 만드는 조각이 이 결과에 구획을 더한다.
 *
 * 목록과 건수는 요약(metadata)으로 만들고, 대기 중인 후보가 있는 문서만 읽는다. 다 정한 문서는
 * 읽지 않는다. 그 결과는 면접 기록의 다시 보기에서 본다.
 * 읽지 못한 후보 문서가 있는 세션은 "뽑지 않은 세션"으로 보이지 않는다. 그 자리에 무엇이 있는지
 * 모르는 채로 분류를 다시 돌리게 하지 않으려는 것이다(분류도 그 자리를 덮어쓰지 않는다).
 */
export async function listReview(
  deps: { records: SessionRecordStore; candidates: CandidateStore },
  input: { keyId: string },
): Promise<ListReviewResult> {
  const [{ summaries: sessions }, listing] = await Promise.all([
    deps.records.listSummaries(input.keyId),
    deps.candidates.list(input.keyId),
  ]);
  const bySession = new Map(sessions.map((s) => [s.sessionId, s]));
  const skipped: SkippedRecord[] = [...listing.skipped];
  const known = new Set([...listing.summaries, ...listing.skipped].map((s) => s.sessionId));

  const withPending = listing.summaries.filter((s) => s.counts.pending > 0);
  const groups = await Promise.all(
    withPending.map(async (summary): Promise<ReviewGroup | null> => {
      const of = { keyId: input.keyId, sessionId: summary.sessionId };
      let stored;
      try {
        stored = await deps.candidates.find(of);
      } catch {
        skipped.push({ sessionId: summary.sessionId, reason: "error" });
        return null;
      }
      const set = stored.kind === "value" ? stored.value : null;
      if (!isKnownCandidateSet(set) || !candidateSetBelongsTo(set, of)) {
        if (stored.kind !== "missing") skipped.push({ sessionId: summary.sessionId, reason: "unreadable" });
        return null;
      }
      const candidates = set.candidates.filter((c) => c.status === "pending").map(viewOf);
      if (candidates.length === 0) return null;
      return { sessionId: summary.sessionId, session: bySession.get(summary.sessionId) ?? null, candidates };
    }),
  );

  const pending = groups
    .filter((g): g is ReviewGroup => g !== null)
    .sort((a, b) => {
      const at = a.session?.startedAt ?? "";
      const bt = b.session?.startedAt ?? "";
      return at < bt ? 1 : at > bt ? -1 : 0;
    });
  const unclassified = newestFirst(
    sessions.filter((s) => s.hasTranscript && s.deletedAt === null && !known.has(s.sessionId)),
  );
  return { pending, unclassified, skipped };
}
