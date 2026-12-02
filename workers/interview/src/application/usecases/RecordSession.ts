import type { ClosingReport } from "../../domain/interview/ClosingReport";
import type { Session } from "../../domain/interview/Session";
import {
  sessionRecordOf,
  storedReportOf,
  transcriptOf,
  type SessionRecord,
} from "../../domain/interview/SessionRecord";
import type { SessionRecordStore } from "../ports";

export interface RecordSessionInput {
  /** 닫힌 세션. 마지막 턴까지 들어 있어야 한다 */
  session: Session;
  /** 종료 리포트. 만들지 못했으면 null 이고, 그래도 대화는 기록한다 */
  report: ClosingReport | null;
  now: Date;
}

/**
 * 끝난 면접을 세션 기록으로 남긴다 (ADR-045 결정 10).
 *
 * 원문, 리포트, 기록 순서로 쓴다. 기록을 마지막에 써야 목록에 보이는 기록이 항상 읽을 수
 * 있는 원문을 가리킨다. 중간에 실패하면 기록 없는 원문이 남을 수 있는데, 같은 세션을
 * 다시 기록하면 같은 키에 덮어쓴다.
 */
export async function recordSession(
  deps: { records: SessionRecordStore },
  input: RecordSessionInput,
): Promise<SessionRecord> {
  const { session, report } = input;
  const keyId = session.key;

  const transcriptKey = await deps.records.saveTranscript(keyId, transcriptOf(session));
  const reportKey = report
    ? await deps.records.saveReport(keyId, storedReportOf(session, report))
    : null;

  const record = sessionRecordOf(session, {
    endedAt: input.now.toISOString(),
    transcriptKey,
    reportKey,
  });
  await deps.records.saveRecord(record);
  return record;
}
