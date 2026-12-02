import { isOwner } from "../../domain/access/KeyRecord";
import type { ClosingReport } from "../../domain/interview/ClosingReport";
import type { Session } from "../../domain/interview/Session";
import {
  sessionRecordOf,
  storedReportOf,
  transcriptOf,
  type SessionRecord,
} from "../../domain/interview/SessionRecord";
import type { ArchiveKey, KeyStore, SessionRecordStore } from "../ports";

export interface RecordSessionInput {
  /** 닫힌 세션. 마지막 턴까지 들어 있어야 한다 */
  session: Session;
  /** 종료 리포트. 만들지 못했으면 null 이고, 그래도 대화는 기록한다 */
  report: ClosingReport | null;
  now: Date;
}

/**
 * 끝난 면접을 세션 기록으로 남긴다 (ADR-045 결정 10). 남기지 않았으면 null 을 돌려준다.
 *
 * **owner 의 세션만 기록한다.** 이 저장소는 만료가 없고, 방문자가 쓴 글자를 저장하는 길은
 * 만들지 않기로 했다(backend.md). 지금은 라우트의 ownerOnly 가 먼저 막지만, 이 유스케이스를
 * 다른 경로가 다시 쓰더라도 열리지 않게 여기서 한 번 더 본다. 판정은 키 이름이 아니라
 * KEYS 의 레코드로 한다(interfaces/http/owner.ts 와 같은 기준).
 *
 * 원문, 리포트, 기록 순서로 쓴다. 기록을 마지막에 써야 목록에 보이는 기록이 항상 읽을 수
 * 있는 원문을 가리킨다. 중간에 실패하면 그때까지 쓴 원문과 리포트를 지우고 실패를 던진다.
 * 기록이 없는 원문은 화면에서 읽을 수도 지울 수도 없어서, 남겨 두면 만료 없이 떠돈다.
 * 닫힌 세션은 다시 답할 수 없으므로 이 함수가 같은 세션으로 다시 불리는 경로도 없다.
 */
export async function recordSession(
  deps: { records: SessionRecordStore; keys: KeyStore },
  input: RecordSessionInput,
): Promise<SessionRecord | null> {
  const { session, report } = input;
  const keyId = session.key;

  const owner = await deps.keys.find(keyId);
  if (!owner || !isOwner(owner)) return null;

  const of = { keyId, sessionId: session.sessionId };
  const written: ArchiveKey[] = [];
  try {
    const transcriptKey = await deps.records.saveTranscript(keyId, transcriptOf(session));
    written.push(transcriptKey);
    const reportKey = report
      ? await deps.records.saveReport(keyId, storedReportOf(session, report))
      : null;
    if (reportKey) written.push(reportKey);

    const record = sessionRecordOf(session, {
      endedAt: input.now.toISOString(),
      transcriptKey,
      reportKey,
    });
    await deps.records.saveRecord(record);
    return record;
  } catch (cause) {
    // 되돌리는 삭제가 또 실패해도 호출부가 알아야 할 것은 처음의 실패다
    await Promise.allSettled(written.map((key) => deps.records.remove(of, key)));
    throw cause;
  }
}
