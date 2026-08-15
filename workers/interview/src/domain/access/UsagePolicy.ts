import type { KeyRecord } from "./KeyRecord";

/** 사용량 윈도우 종류. 저장소의 키 형식과 TTL은 어댑터가 안다. */
export type UsageWindow = "day" | "month";

/** 판정 시점의 각 윈도우 소비량. */
export interface UsageSnapshot {
  day: number;
  month: number;
}

export type UsageDecision =
  | { allowed: true; consume: UsageWindow[] }
  | { allowed: false; window: UsageWindow };

/**
 * 한 턴을 더 쓸 수 있는지 판정한다. 저장소도 시각도 모르는 순수 함수 —
 * 카운터 스냅샷과 레코드의 상한만 비교한다.
 *
 * 경계: 소비량이 상한과 같아지는 순간 차단한다(limit=2면 3번째 턴에서 거부).
 * 일 한도를 먼저 보므로 둘 다 초과면 day가 사유가 된다.
 */
export function decideUsage(record: KeyRecord, snapshot: UsageSnapshot): UsageDecision {
  if (snapshot.day >= record.dailyLimit) return { allowed: false, window: "day" };
  if (snapshot.month >= record.monthlyLimit) return { allowed: false, window: "month" };
  return { allowed: true, consume: ["day", "month"] };
}
