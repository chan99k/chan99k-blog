/**
 * ADR-024 계층4 — 전 tier 합산 월 예산. tier별 한도를 다 통과해도 여기서 막힌다.
 * 이 상한이 owner 무제한 정책의 실질적 안전망이다.
 */
export const MONTHLY_BUDGET_KRW = 15000;

/** MVP Sonnet 단일 정액 근사. Phase 3 tier 분기 시 토큰 비례로 대체 */
export const COST_PER_TURN_KRW = 25;

export function isBudgetExhausted(spentKrw: number): boolean {
  return spentKrw >= MONTHLY_BUDGET_KRW;
}

/**
 * 턴 수를 금액으로 환산한다. 저장소는 턴을 세기만 하고, 거기에 값을 매기는 것은
 * 도메인의 일이다 — 단가가 바뀌면 어댑터가 아니라 여기만 고친다.
 */
export function costOfTurns(turns: number): number {
  return turns * COST_PER_TURN_KRW;
}
