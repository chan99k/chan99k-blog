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

  const closed = closedReason(record, now);
  if (closed) return { allowed: false, reason: closed };
  if (snapshot.total >= record.totalLimit) return { allowed: false, reason: "exhausted" };

  return { allowed: true, metered: true };
}

/**
 * 초대가 닫혔는가(회수, 만료). 남은 턴과 상관없는 판정이라 초대 확인과 동의 기록도 이것을 쓴다.
 * 순서는 decideUsage 와 같다(회수가 먼저)
 */
export function closedReason(record: ReviewerKeyRecord, now: Date): "revoked" | "expired" | null {
  if (record.revoked) return "revoked";
  if (isExpired(record, now)) return "expired";
  return null;
}

/**
 * 쓴 턴 수. KV 집계(counted)는 방금 쓴 키를 늦게 보일 수 있어서, 초대 링크의 줄(InviteState)이 센 값(gated)을
 * 하한으로 둔다. 둘 가운데 큰 쪽이다. 줄이 없으면 gated 는 0 이다
 */
export function usedTurns(counted: number, gated: number): number {
  return Math.max(counted, gated);
}

/** 남은 턴. 0 아래로 내려가지 않는다 */
export function remainingTurns(record: ReviewerKeyRecord, used: number): number {
  return Math.max(0, record.totalLimit - used);
}

/** 만료 시각에 도달하는 순간 만료다(경계 포함). 파싱 불가한 값은 만료로 간주해 막는 쪽으로 넘어진다. */
export function isExpired(record: ReviewerKeyRecord, now: Date): boolean {
  const expiry = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiry)) return true;
  return now.getTime() >= expiry;
}

/**
 * KV 집계(turn:<keyId>:)를 초대 만료 뒤 얼마나 더 붙잡아 두는가. 집계가 레코드보다 먼저 사라져 만료 직전에 총량이
 * 되살아나는 일을 막는 여유다. 저장 TTL(infrastructure/kv/counters.ts 의 ttlUntil)이 이 값을 쓴다
 */
export const TALLY_RETAIN_AFTER_EXPIRY_MS = 86_400_000;

/** KV 가 기한이 지난 키를 지우기까지 걸릴 수 있는 지연을 덮는 여유 */
const TALLY_PURGE_SLACK_MS = 3_600_000;

/**
 * 이 초대의 KV 집계가 아직 남아 있을 수 있는가. 만료 + 하루(+ 지우기 지연 한 시간)가 지나면 집계 키는 모두 기한이
 * 지났으므로 셀 것이 없다. 운영 요약(ReadOpsSummary)은 그런 초대의 집계를 KV list 로 세지 않는다(C9K-471).
 * 만료 시각을 읽을 수 없으면 남아 있을 수 있다고 본다(세는 쪽으로 넘어진다)
 */
export function tallyMayRemain(record: ReviewerKeyRecord, now: Date): boolean {
  const expiry = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiry)) return true;
  return now.getTime() < expiry + TALLY_RETAIN_AFTER_EXPIRY_MS + TALLY_PURGE_SLACK_MS;
}
