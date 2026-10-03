import type { ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import { isExpired } from "../../domain/access/UsagePolicy";
import { AppError } from "../../errors";
import type { InviteTokenReader, KeyStore, UsageCounter } from "../ports";

export interface VerifyInviteResult {
  record: ReviewerKeyRecord;
  /** 이번 검증이 이 회사의 첫 방문이었는가 — 추적 로그의 신호 */
  firstVisit: boolean;
  /** 이번 검증 시점의 잔여 턴 - 0 이하로 내려가지 않는다 */
  turnsRemaining: number;
}

/**
 * 초대 토큰을 검증하고 방문을 기록한다.
 *
 * 토큰은 "누구인지"만 싣고, 잔여·회수 상태는 KV 레코드가 소유한다. 서명된 토큰만으로는
 * 회수가 불가능하기 때문이다 — 서명 시크릿을 돌리면 전 tier가 한꺼번에 죽는다.
 */
export async function verifyInvite(
  deps: { keys: KeyStore; invites: InviteTokenReader; usage: UsageCounter },
  token: string,
  now: Date,
): Promise<VerifyInviteResult> {
  const key = await deps.invites.read(token);
  if (!key) throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");

  const record = await deps.keys.find(key);
  if (!record || record.role !== "reviewer") {
    throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");
  }
  if (record.revoked) throw new AppError("INVITE_REVOKED", 403, "회수된 초대 링크입니다");
  if (isExpired(record, now)) {
    throw new AppError("INVITE_EXPIRED", 403, "초대 링크가 만료되었습니다");
  }

  const firstVisit = !record.firstSeenAt;
  const stamp = now.toISOString();
  await deps.keys.save({
    ...record,
    firstSeenAt: record.firstSeenAt ?? stamp,
    lastSeenAt: stamp,
  });

  const used = (await deps.usage.read(record.key)).total;
  const turnsRemaining = Math.max(0, record.totalLimit - used);

  return { record, firstVisit, turnsRemaining };
}
