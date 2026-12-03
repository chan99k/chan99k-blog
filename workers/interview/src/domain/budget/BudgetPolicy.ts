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

/**
 * 표현 후보 분류 한 번을 턴 몇 개로 치는가 (조각 7b). 분류는 세션 하나의 질문과 답을 한꺼번에
 * 보내고(최대 12,000자) 후보 세 개까지를 받아(출력 상한 4096 토큰) 면접 한 턴보다 입력과 출력이 크다.
 * 어림(2026-12-03, claude-sonnet-5 를 입력 100만 토큰당 2달러, 출력 10달러, 1달러 1,400원으로 계산):
 * 한글을 글자당 1토큰으로 보수적으로 잡으면 최악은 입력 약 13,000토큰과 출력 4,096토큰으로 약 94원,
 * 보통 면접(답 3~5개)은 약 25원이다. 최악을 덮도록 4턴(100원)으로 잡았다.
 * ADR-045 결정 6 의 실제 토큰 과금이 생기면 이 어림을 걷는다.
 */
export const CLASSIFY_COST_TURNS = 4;
