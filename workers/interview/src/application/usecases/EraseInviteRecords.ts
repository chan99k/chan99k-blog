import type { ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import { AppError } from "../../errors";
import type { ChatGateAdmin, ChatRecordAdmin, InviteClosure, InviteDirectory, KeyStore, UsageAdmin } from "../ports";

export interface EraseInviteRecordsDeps {
  keys: KeyStore;
  chatRecords: ChatRecordAdmin;
  usageAdmin: UsageAdmin;
  /** 줄 DO 바인딩이 없으면 비어 있다. 그때는 지울 줄 상태도 없다 */
  gate?: ChatGateAdmin;
  /** 운영자가 닫았다는 표시(C9K-471, M2). 줄 DO 바인딩이 없으면 비어 있다 */
  closure?: InviteClosure;
}

export interface EraseInviteRecordsResult {
  keyId: string;
  /** 지운 뒤 다시 읽었을 때 revoked:true 가 남아 있는가. false 면 화면이 회수를 다시 하라고 알린다 */
  revoked: boolean;
  removed: { chatTurns: number; tallies: number; gate: "reset" | "unavailable" };
}

/**
 * 초대 링크 하나의 이용 기록을 지운다(C9K-434, 처리방침의 운영자 삭제 도구).
 *
 * 지우는 것: ChatKeyGate 의 상태, DRILLS 의 chat-turn 기록, COUNTERS 의 집계(turn:<keyId>:). 이 순서로 지운다(줄이 먼저).
 * 남기는 것: KEYS 의 초대 레코드(회사, 발급과 만료, firstSeenAt, lastSeenAt, 동의 시각), 다른 링크의 기록,
 * 채팅 몫과 면접 몫의 월 합계(초대 링크와 이어지지 않는 숫자), 답하지 못한 질문(누가 물었는지 없음).
 *
 * 먼저 회수한다. 회수가 확인되지 않으면 아무것도 지우지 않고 REVOKE_UNCONFIRMED(409)로 멈춘다. 집계와 줄을 지우면 쓴 질문 수가 0 으로 돌아가므로, 링크가 살아 있으면 초대 한도(ADR-024)를
 * 새로 받는 셈이 된다. 회수는 ops.md 규칙대로 레코드를 읽어 그 위에 revoked:true 를 얹는다(KeyStore.save 가
 * 만료 + 90일 기한을 함께 건다). 지운 뒤에 다시 읽어 회수가 남았는지 본다. 채팅 동의와 초대 확인도 레코드를 읽어
 * 얹어 쓰므로 그사이 회수 전 레코드로 덮였을 수 있다(KV 에 조건부 쓰기가 없다). 사라졌으면 한 번 더 얹는다.
 */
export async function eraseInviteRecords(
  deps: EraseInviteRecordsDeps,
  input: { keyId: string },
): Promise<EraseInviteRecordsResult> {
  await requireInvite(deps.keys, input.keyId);
  // 회수를 쓰기 전에 표시를 남긴다. 그사이 레코드를 읽어 얹어 쓴 요청(방문 기록, 동의)은 쓴 뒤에 이 표시를 보고 회수를 다시
  // 얹는다(InviteClosure.ts). 표시를 남기지 못해도 지우기는 예전처럼 한다(회수 확인이 남은 방어선이다)
  await deps.closure?.mark(input.keyId, "revoked").catch(() => undefined);
  // 회수 없이 지우지 않는다(ops.md). 회수가 확인되지 않으면 아무것도 지우지 않고 409 로 멈춘다.
  // 지금 지우면 집계가 0 으로 돌아간 살아 있는 링크가 남는다. 화면은 잠시 뒤 다시 시도하라고 안내한다
  if (!(await revoke(deps.keys, input.keyId))) {
    throw new AppError("REVOKE_UNCONFIRMED", 409, "회수가 확인되지 않아 지우지 않았습니다. 잠시 뒤 다시 시도해 주세요");
  }

  // 줄을 먼저 비운다. 처리 중이던 턴은 끝날 때 잠금이 사라진 것을 보고 턴 기록을 쓰지 않는다(InviteTurn.recordable, C9K-471).
  // 기록을 먼저 지우고 줄을 나중에 비우면, 그사이 끝난 턴의 기록이 지운 뒤에 남는다
  let gate: "reset" | "unavailable" = "unavailable";
  if (deps.gate) {
    await deps.gate.reset(input.keyId);
    gate = "reset";
  }
  let chatTurns = await deps.chatRecords.removeTurns(input.keyId);
  const tallies = await deps.usageAdmin.clear(input.keyId);

  const revoked = await revoke(deps.keys, input.keyId);
  // 한 번 더 지운다. 줄을 비우기 직전에 잠금을 푼 턴은 기록을 쓰는 중일 수 있다(잠금 해제와 기록 쓰기 사이, 수 ms).
  // KV list 가 방금 쓴 키를 못 볼 수 있어 완전히 막지는 못한다(PR 본문의 남은 위험)
  chatTurns += await deps.chatRecords.removeTurns(input.keyId);
  return { keyId: input.keyId, revoked, removed: { chatTurns, tallies, gate } };
}

export interface RemoveInviteDeps extends EraseInviteRecordsDeps {
  invites: InviteDirectory;
}

export interface RemoveInviteResult extends EraseInviteRecordsResult {
  /** 지운 뒤 다시 읽었을 때 레코드가 없는가 */
  recordRemoved: boolean;
}

/**
 * 삭제 요청(처리방침 6번)을 처리한다. 이용 기록을 지운 뒤(eraseInviteRecords) 초대 레코드까지 지운다.
 * 레코드가 없으면 그 토큰은 어떤 경로에서도 401 이다(VerifyInvite, AnswerChat 이 레코드를 먼저 읽는다).
 * 초대 확인이 지우기 직전의 레코드를 읽어 지운 뒤에 다시 쓸 수 있어서, 지운 뒤 다시 읽고 남았으면 한 번 더 지운다.
 */
export async function removeInvite(deps: RemoveInviteDeps, input: { keyId: string }): Promise<RemoveInviteResult> {
  const erased = await eraseInviteRecords(deps, input);
  // 지우기 전에 removed 표시를 남긴다. 그사이 레코드를 쓴 초대 확인은 쓴 뒤에 이 표시를 보고 레코드를 다시 지운다
  await deps.closure?.mark(input.keyId, "removed").catch(() => undefined);
  let recordRemoved = false;
  for (let attempt = 0; attempt < 2 && !recordRemoved; attempt++) {
    await deps.invites.remove(input.keyId);
    recordRemoved = (await deps.keys.find(input.keyId)) === null;
  }
  return { ...erased, recordRemoved };
}

async function requireInvite(keys: KeyStore, keyId: string): Promise<ReviewerKeyRecord> {
  const record = await keys.find(keyId);
  if (!record || record.role !== "reviewer") {
    throw new AppError("INVITE_NOT_FOUND", 404, "그 초대 링크의 레코드가 없습니다");
  }
  return record;
}

/** 읽고 얹어 쓰고 다시 읽는다. 두 번까지 한다. 마지막에 읽은 레코드에 revoked:true 가 있으면 true */
async function revoke(keys: KeyStore, keyId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await keys.find(keyId);
    if (!current || current.role !== "reviewer") return false;
    if (current.revoked === true) return true;
    await keys.save({ ...current, revoked: true });
    const after = await keys.find(keyId);
    if (after && after.role === "reviewer" && after.revoked === true) return true;
  }
  return false;
}
