import type { ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import { AppError } from "../../errors";
import type { ChatGateTally, InviteTokenReader, KeyStore, UsageCounter } from "../ports";
import { closedByOperator, honorInviteClosure, type InviteClosureDeps } from "./InviteClosure";
import { assertInviteOpen, remainingInviteTurns } from "./InviteTurn";

export interface VerifyInviteResult {
  record: ReviewerKeyRecord;
  /** 이번 검증이 이 회사의 첫 방문이었는가 — 추적 로그의 신호 */
  firstVisit: boolean;
  /** 이번 검증 시점의 잔여 턴. 채팅 턴, 채팅 상태와 같은 규칙으로 센다(InviteTurn). 0 아래로 내려가지 않는다 */
  turnsRemaining: number;
}

/**
 * 초대 토큰을 검증하고 방문을 기록한다.
 *
 * 토큰은 "누구인지"만 싣고, 잔여·회수 상태는 KV 레코드가 소유한다. 서명된 토큰만으로는
 * 회수가 불가능하기 때문이다 — 서명 시크릿을 돌리면 전 tier가 한꺼번에 죽는다.
 */
export async function verifyInvite(
  deps: {
    keys: KeyStore;
    invites: InviteTokenReader;
    usage: UsageCounter;
    gateTally?: ChatGateTally;
    /** 운영자가 닫았다는 표시. 방문 기록을 쓴 뒤에 읽는다(C9K-471). 없으면(로컬 연습 런타임) 보지 않는다 */
    inviteClosure?: InviteClosureDeps;
  },
  token: string,
  now: Date,
): Promise<VerifyInviteResult> {
  const key = await deps.invites.read(token);
  if (!key) throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");

  const record = await deps.keys.find(key);
  if (!record || record.role !== "reviewer") {
    throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");
  }
  assertInviteOpen(record, now);

  const firstVisit = !record.firstSeenAt;
  const stamp = now.toISOString();
  await deps.keys.save({
    ...record,
    firstSeenAt: record.firstSeenAt ?? stamp,
    lastSeenAt: stamp,
  });
  // 회수나 삭제와 겹친 방문 기록이 레코드를 되살리지 않게, 쓴 뒤에 운영자의 표시를 따른다(C9K-471, M2)
  closedByOperator(await honorInviteClosure({ keys: deps.keys, closure: deps.inviteClosure }, key));

  const turnsRemaining = await remainingInviteTurns(deps, record);

  return { record, firstVisit, turnsRemaining };
}
