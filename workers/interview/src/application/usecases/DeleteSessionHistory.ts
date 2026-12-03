import {
  belongsTo,
  isDeleted,
  isKnownRecord,
  markDeleted,
  recordDamage,
  summarize,
  type SessionRecord,
  type SessionSummary,
} from "../../domain/interview/SessionRecord";
import { isOwnedBy } from "../../domain/interview/Session";
import { AppError, IncompleteDeleteError, type LeftoverPart } from "../../errors";
import type { CandidateStore, SessionRecordStore, SessionStore } from "../ports";

export interface DeleteSessionHistoryInput {
  keyId: string;
  sessionId: string;
  now: Date;
}

export interface DeleteSessionHistoryResult {
  /** 지운 뒤의 요약. 손상된 기록을 통째로 치웠으면 null 이다 */
  session: SessionSummary | null;
  /**
   * 기록을 고친 뒤 후보 문서를 한 번 더 지우다 실패했으면 그 오류다(C9K-438 의 두 번째 지우기).
   * 지우기는 성공으로 답하므로 화면에 실패를 알리지 않는다. 대신 흔적 없이 삼키지 않도록
   * 라우트가 로그로 남긴다(application 은 로그를 쓰지 않는다). 실패하지 않았으면 null 이다
   */
  candidatesRetryError: unknown;
}

/**
 * 지난 면접 하나의 대화 원문과 종료 리포트를 지운다 (C9K-418 결정 4).
 *
 * 지우는 것은 이 주체의 이 세션으로 정해지는 자리 둘(원문, 리포트)과, 아직 만료되지 않은
 * 진행 세션의 사본이다. 접두사를 훑어 "이 세션의 것으로 보이는 키"를 지우지 않는다.
 * KV list 는 방금 쓴 키를 못 볼 수 있어, 그 방식은 지워야 할 것을 남기거나 남의 것을
 * 지운다(환불과 같은 함정).
 *
 * 세션 기록은 남기고 지운 시각만 적는다. 승인되어 git 에 들어간 표현도 남는다.
 * 그 세션의 표현 후보 문서(후보 문단과 근거가 된 답변 조각)도 지운다(조각 7b). 승인했지만 아직
 * 파일로 옮기지 않은 후보도 함께 사라진다. 화면이 확인 단계에서 이를 알린다.
 * 순서: 원문, 리포트, 후보, 진행 세션 사본을 지운 뒤에 기록을 고치고, 후보를 한 번 더 지운다(겹친 분류가
 * 그 사이에 쓴 문서, C9K-438). 기록을 고치기 전에 실패하면 기록이
 * 지워지지 않은 채로 남아 다시 누르면 처음부터 다시 지운다. 이미 지운 세션을 다시 지워도 성공한다.
 *
 * 기록 본문이 손상된 경우(JSON 이 아니거나, 객체가 아니거나, 읽을 줄 아는 판인데 모양이
 * 틀리다. recordDamage)에는 원문, 리포트, 후보, 진행 세션의 사본을 지우고 마지막에 기록 키도
 * 지운다. 손상된 기록은 요약을 만들 수 없어 남겨 봐야 목록에 나오지 않고, 남은 키는 화면에서
 * 치울 길이 없다. 그래서 돌려주는 요약이 없다(null). 자리는 요청의 주체와 세션 id 로만
 * 계산하므로 남의 것은 지워지지 않는다. 앞의 넷 가운데 하나라도 지우지 못하면 기록 키를 남기고
 * 무엇이 남았는지를 든 IncompleteDeleteError 를 던진다. 기록 키가 남아 있으니 목록이 계속
 * 치울 대상으로 보여 주고, 다시 누르면 처음부터 다시 지운다.
 *
 * 저장소가 실패해 기록을 읽지 못한 경우에는 아무것도 지우지 않고 그대로 던진다. 기록이
 * 멀쩡할 수 있고, 모르는 판일 수도 있다. 화면이 실패라고 답하는데 되돌릴 수 없는 삭제가
 * 이미 일어나 있으면 안 된다. 둘을 가르는 것은 포트의 Stored 다(손상은 corrupt, 저장소의
 * 실패는 예외).
 *
 * 기록이 없거나, 판이 없거나 읽을 줄 모르는 판이거나, 본문이 남의 것이면 아무것도 지우지
 * 않고 404 다.
 * 읽을 줄 모르는 판은 이 코드보다 새 코드가 쓴 기록이다(롤백 중일 수 있다). 무엇이 딸려
 * 있는지 모르는 채로 지우지 않는다.
 */
export async function deleteSessionHistory(
  deps: { records: SessionRecordStore; sessions: SessionStore; candidates: CandidateStore },
  input: DeleteSessionHistoryInput,
): Promise<DeleteSessionHistoryResult> {
  // 저장소가 실패하면 여기서 던져지고 아무것도 지워지지 않는다
  const found = await deps.records.findRecord(input.keyId, input.sessionId);
  const damaged =
    found.kind === "corrupt" || (found.kind === "value" && recordDamage(found.value) === "damaged");
  if (damaged) {
    await purgeDamaged(deps, input);
    return { session: null, candidatesRetryError: null };
  }
  const record = found.kind === "value" ? found.value : null;
  // 기준은 기록 본문이 아니라 요청이다(ReadSessionHistory 와 같은 이유)
  if (!isKnownRecord(record) || !belongsTo(record, input)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }
  return deleteKnown(deps, input, record);
}

async function deleteKnown(
  deps: { records: SessionRecordStore; sessions: SessionStore; candidates: CandidateStore },
  input: DeleteSessionHistoryInput,
  record: SessionRecord,
): Promise<DeleteSessionHistoryResult> {
  const of = { keyId: input.keyId, sessionId: input.sessionId };
  if (isDeleted(record)) {
    // 이미 지운 세션도 후보 문서는 다시 지운다. 분류가 지우기와 겹쳐 지운 뒤에 저장한 문서가 있을 수 있고,
    // 다시 보기의 "남은 후보 치우기"가 이 길을 부른다(C9K-438). 없는 것을 지우는 일은 조용히 성공한다
    await deps.candidates.remove(of);
    return { session: summarize(record), candidatesRetryError: null };
  }

  // 기록이 "있다"고 적은 것만이 아니라 둘 다 지운다. 없는 것을 지우는 일은 조용히 성공하고,
  // 기록과 어긋나게 남은 원문이 있어도 함께 사라진다
  await deps.records.removeTranscript(of);
  await deps.records.removeReport(of);
  await deps.candidates.remove(of);
  // 기록의 주인을 위에서 확인했으므로 이 세션 id 는 이 주체의 것이다
  await deps.sessions.remove(input.sessionId);

  // 기록을 펼쳐서 고치므로 이 코드가 모르는 필드와 저장된 주제 값이 그대로 남는다
  const deleted = markDeleted(record, input.now.toISOString());
  await deps.records.saveRecord(deleted);
  // 기록을 고친 뒤에 후보를 한 번 더 지운다(C9K-438). 위의 후보 지우기와 기록 고침 사이에 겹친 분류가
  // 저장하고, 아직 살아 있는 기록을 보고 201 로 끝날 수 있다. 분류의 사후 확인이 기록 고침보다 뒤면
  // 분류가 스스로 치우고, 앞이면 저장도 앞이므로 여기서 치워진다.
  // 이것이 실패해도 지우기는 성공으로 답한다. 원문, 리포트, 후보의 첫 지우기는 이미 끝났고 기록도
  // 지운 상태다. 남은 문서가 있다면 겹친 분류가 쓴 것뿐이고, 다시 보기가 알리며(leftoverCandidates)
  // 지우기를 다시 누르면 위의 isDeleted 길이 치운다. DELETE_INCOMPLETE 는 "기록 키가 남아 처음부터 다시
  // 지운다"는 손상 기록의 계약이라 여기에 쓰지 않는다
  // 실패는 결과에 실어 라우트가 로그로 남긴다
  const candidatesRetryError = await deps.candidates.remove(of).then(
    () => null,
    (e: unknown) => e ?? new Error("candidates remove failed"),
  );
  return { session: summarize(deleted), candidatesRetryError };
}

/**
 * 손상된 기록을 치운다. 원문, 리포트, 후보, 진행 세션의 사본을 함께 지우고, 모두 지워졌을 때만
 * 기록 키를 지운다. 남은 것이 있으면 그 목록을 든 실패를 던진다.
 */
async function purgeDamaged(
  deps: { records: SessionRecordStore; sessions: SessionStore; candidates: CandidateStore },
  who: { keyId: string; sessionId: string },
): Promise<void> {
  const of = { keyId: who.keyId, sessionId: who.sessionId };
  const parts: [LeftoverPart, Promise<void>][] = [
    ["transcript", deps.records.removeTranscript(of)],
    ["report", deps.records.removeReport(of)],
    ["candidates", deps.candidates.remove(of)],
    ["live", removeOwnLiveSession(deps.sessions, who)],
  ];
  const settled = await Promise.allSettled(parts.map(([, done]) => done));
  const remaining = parts.filter((_, i) => settled[i].status === "rejected").map(([part]) => part);
  if (remaining.length > 0) throw new IncompleteDeleteError([...remaining, "record"]);
  try {
    await deps.records.removeRecord(who.keyId, who.sessionId);
  } catch {
    throw new IncompleteDeleteError(["record"]);
  }
}

/**
 * 기록으로 주인을 확인하지 못한 채 진행 세션의 사본을 지울 때 쓴다. 진행 세션의 자리에는
 * 주체가 들어 있지 않아서(sess:{id}), 세션을 읽어 이 주체의 것일 때만 지운다.
 */
async function removeOwnLiveSession(
  sessions: SessionStore,
  who: { keyId: string; sessionId: string },
): Promise<void> {
  const live = await sessions.find(who.sessionId);
  if (live && isOwnedBy(live, who.keyId)) await sessions.remove(who.sessionId);
}
