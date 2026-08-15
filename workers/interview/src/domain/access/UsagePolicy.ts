import { isOwner, type KeyRecord, type ReviewerKeyRecord } from "./KeyRecord";

/** 판정 시점의 소비량. reviewer만 의미가 있다(owner는 세지 않는다). */
export interface UsageSnapshot {
  total: number;
}

export type DenialReason = "revoked" | "expired" | "exhausted";

export type UsageDecision =
  | { allowed: true; metered: boolean }
  | { allowed: false; reason: DenialReason };

/**
 * 한 턴을 더 쓸 수 있는지 판정한다. 저장소도 네트워크도 모르는 순수 함수.
 *
 * owner는 metered=false — 카운터를 아예 건드리지 않는다. 본인 사용은 무제한이고,
 * 유일한 상한은 호출부의 전역 월 예산(BudgetPolicy)이다.
 *
 * reviewer 판정 순서는 revoked → expired → exhausted 다. 회수(revoked)를 가장 먼저
 * 보는 이유는 유출 대응이 다른 어떤 조건보다 먼저 이겨야 하기 때문이다.
 */
export function decideUsage(
  record: KeyRecord,
  snapshot: UsageSnapshot,
  now: Date,
): UsageDecision {
  if (isOwner(record)) return { allowed: true, metered: false };

  if (record.revoked) return { allowed: false, reason: "revoked" };
  if (isExpired(record, now)) return { allowed: false, reason: "expired" };
  if (snapshot.total >= record.totalLimit) return { allowed: false, reason: "exhausted" };

  return { allowed: true, metered: true };
}

/** 만료 시각에 도달하는 순간 만료다(경계 포함). 파싱 불가한 값은 만료로 간주해 막는 쪽으로 넘어진다. */
export function isExpired(record: ReviewerKeyRecord, now: Date): boolean {
  const expiry = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiry)) return true;
  return now.getTime() >= expiry;
}
