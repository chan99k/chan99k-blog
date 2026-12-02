import {
  belongsTo,
  isDeleted,
  markDeleted,
  summarize,
  type SessionSummary,
} from "../../domain/interview/SessionRecord";
import { AppError } from "../../errors";
import type { SessionRecordStore, SessionStore } from "../ports";

export interface DeleteSessionHistoryInput {
  keyId: string;
  sessionId: string;
  now: Date;
}

/**
 * 지난 면접 하나의 대화 원문과 종료 리포트를 지운다 (C9K-418 결정 4).
 *
 * 지우는 것은 세션 기록에 적힌 키 둘과, 아직 만료되지 않은 진행 세션의 사본이다.
 * 접두사를 훑어 "이 세션의 것으로 보이는 키"를 지우지 않는다. KV list 는 방금 쓴 키를
 * 못 볼 수 있어, 그 방식은 지워야 할 것을 남기거나 남의 것을 지운다(환불과 같은 함정).
 *
 * 세션 기록은 남기고 지운 시각만 적는다. 승인되어 git 에 들어간 표현도 남는다.
 * 순서: 원문, 리포트, 진행 세션 사본을 지운 뒤에 기록을 고친다. 중간에 실패하면 기록에
 * 키가 그대로 있어 다시 누르면 이어서 지운다. 이미 지운 세션을 다시 지워도 성공한다.
 */
export async function deleteSessionHistory(
  deps: { records: SessionRecordStore; sessions: SessionStore },
  input: DeleteSessionHistoryInput,
): Promise<SessionSummary> {
  const record = await deps.records.findRecord(input.keyId, input.sessionId);
  // 기준은 기록 본문이 아니라 요청이다(ReadSessionHistory 와 같은 이유)
  if (!record || !belongsTo(record, input)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }
  if (isDeleted(record)) return summarize(record);

  const of = { keyId: input.keyId, sessionId: input.sessionId };
  if (record.transcriptKey) await deps.records.remove(of, record.transcriptKey);
  if (record.reportKey) await deps.records.remove(of, record.reportKey);
  // 기록의 주인을 위에서 확인했으므로 이 세션 id 는 이 주체의 것이다
  await deps.sessions.remove(input.sessionId);

  const deleted = markDeleted(record, input.now.toISOString());
  await deps.records.saveRecord(deleted);
  return summarize(deleted);
}
