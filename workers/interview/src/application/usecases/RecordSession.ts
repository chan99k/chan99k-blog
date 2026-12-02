import { isOwner } from "../../domain/access/KeyRecord";
import type { ClosingReport } from "../../domain/interview/ClosingReport";
import type { Session } from "../../domain/interview/Session";
import {
  belongsTo,
  isDeleted,
  isKnownRecord,
  sessionRecordOf,
  storedReportOf,
  transcriptOf,
  type SessionRecord,
} from "../../domain/interview/SessionRecord";
import { CorruptRecordError } from "../../errors";
import type { KeyStore, SessionRecordStore } from "../ports";

export interface RecordSessionInput {
  /** 닫힌 세션. 마지막 턴까지 들어 있어야 한다 */
  session: Session;
  /** 종료 리포트. 만들지 못했으면 null 이고, 그래도 대화는 기록한다 */
  report: ClosingReport | null;
  now: Date;
}

/** 기록의 어느 단계인가. 실패를 알릴 때 "어디서"를 말하는 데 쓴다 */
export type RecordStage = "owner" | "existing" | "transcript" | "report" | "record";

/**
 * 세션 기록을 남기다 실패했다. 어느 단계였는지와 원인을 든다.
 * 문구에는 단계만 넣는다. 원인의 문구에는 저장소 키(주체의 주소 포함)가 섞일 수 있어서,
 * 이 오류를 그대로 로그에 찍어도 그 글자가 따라 나가지 않게 한다. 원인은 cause 로 든다.
 */
export class RecordSessionError extends Error {
  constructor(
    public readonly stage: RecordStage,
    cause: unknown,
  ) {
    super(`세션 기록 실패 (${stage})`, { cause });
    this.name = "RecordSessionError";
  }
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
 *
 * 이미 기록이 있는 세션은 다시 쓰지 않는다. 자리가 세션마다 하나로 정해져 있어서, 두 번째
 * 기록이 실패해 되돌리면 첫 번째 기록의 원문을 지우게 된다. 닫힌 세션은 다시 답할 수
 * 없지만, 마지막 턴 요청이 동시에 둘 들어오면 둘 다 닫힘 확인을 지나 여기까지 올 수
 * 있다(AnswerTurn 에 잠금이 없다). 있는 기록이 이 세션의 멀쩡한 기록이면 그것을 돌려주고,
 * 지워졌거나 남의 것이거나 읽을 줄 모르는 판이면 "기록됨"으로 답하지 않는다(null).
 * 어느 쪽이든 덮어쓰지 않는다.
 * NOTE 이 확인과 쓰기 사이에도 잠금은 없다. 두 요청이 모두 "기록 없음"을 본 뒤 한쪽의
 * 쓰기가 실패하면 여전히 다른 쪽의 원문을 지울 수 있다. KV 에는 조건부 쓰기가 없어
 * 여기서 닫을 수 없는 틈이고, owner 한 사람이 같은 답을 동시에 두 번 보내야 닿는다.
 */
export async function recordSession(
  deps: { records: SessionRecordStore; keys: KeyStore },
  input: RecordSessionInput,
): Promise<SessionRecord | null> {
  const { session, report } = input;
  const keyId = session.key;
  const of = { keyId, sessionId: session.sessionId };

  let stage: RecordStage = "owner";
  let wrote = false;
  try {
    const owner = await deps.keys.find(keyId);
    if (!owner || !isOwner(owner)) return null;

    stage = "existing";
    const existing = await deps.records.findRecord(keyId, session.sessionId);
    // 그 자리에 손상된 값이 있으면 덮어쓰지 않고 실패한다. 무엇이 있었는지 모른다
    if (existing.kind === "corrupt") throw new CorruptRecordError("record");
    if (existing.kind === "value") {
      const found = existing.value;
      const intact = isKnownRecord(found) && belongsTo(found, of) && !isDeleted(found);
      return intact ? found : null;
    }

    stage = "transcript";
    wrote = true;
    await deps.records.saveTranscript(keyId, transcriptOf(session));

    stage = "report";
    if (report) await deps.records.saveReport(keyId, storedReportOf(session, report));

    stage = "record";
    const record = sessionRecordOf(session, {
      endedAt: input.now.toISOString(),
      hasReport: report !== null,
    });
    await deps.records.saveRecord(record);
    return record;
  } catch (cause) {
    // 쓰기를 시작했으면 원문과 리포트를 모두 지운다. 실패한 쓰기가 실제로는 들어갔을 수도
    // 있어서 어디까지 썼는지 따지지 않는다. 되돌리는 삭제가 또 실패해도 호출부가 알아야
    // 할 것은 처음의 실패다
    if (wrote) {
      await Promise.allSettled([deps.records.removeTranscript(of), deps.records.removeReport(of)]);
    }
    throw new RecordSessionError(stage, cause);
  }
}
