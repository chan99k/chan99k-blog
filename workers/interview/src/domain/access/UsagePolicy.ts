import type { InviteLink } from "./InviteLink";
import type { OwnerKeyRecord } from "./KeyRecord";

export type DenialReason = "revoked" | "expired" | "exhausted";

export type UsageDecision =
  | { allowed: true; metered: boolean }
  | { allowed: false; reason: DenialReason };

/**
 * 초대 링크가 막힌 이유. 막히지 않았으면 null. 저장소도 네트워크도 모르는 순수 함수이고 거절 판정의 SSOT 다.
 *
 * 순서는 revoked -> expired -> exhausted 다. 회수(revoked)를 가장 먼저 보는 이유는 유출 대응이 다른 어떤 조건보다
 * 먼저 이겨야 하기 때문이다. 초대 확인과 동의 기록은 회수와 만료만 막고 소진(exhausted)은 통과시킨다(남은 턴 0 으로
 * 들어올 수 있다). 채팅 턴은 셋 다 막는다.
 */
export function denialOf(link: InviteLink, now: Date): DenialReason | null {
  if (link.revoked) return "revoked";
  if (isExpired(link.record, now)) return "expired";
  if (link.used >= link.record.totalLimit) return "exhausted";
  return null;
}

/**
 * 한 턴을 더 쓸 수 있는지 판정한다.
 *
 * owner는 metered=false 다. 쓴 턴 수를 아예 건드리지 않는다. 본인 사용은 무제한이고,
 * 유일한 상한은 호출부의 전역 월 예산(BudgetPolicy)이다.
 */
export function decideUsage(subject: OwnerKeyRecord | InviteLink, now: Date): UsageDecision {
  if ("role" in subject) return { allowed: true, metered: false };
  const denial = denialOf(subject, now);
  return denial ? { allowed: false, reason: denial } : { allowed: true, metered: true };
}

/** 남은 턴. 0 아래로 내려가지 않는다 */
export function remainingTurns(link: Pick<InviteLink, "record" | "used">): number {
  return Math.max(0, link.record.totalLimit - link.used);
}

/** 만료 시각에 도달하는 순간 만료다(경계 포함). 파싱 불가한 값은 만료로 간주해 막는 쪽으로 넘어진다. */
export function isExpired(record: { expiresAt: string }, now: Date): boolean {
  const expiry = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiry)) return true;
  return now.getTime() >= expiry;
}
