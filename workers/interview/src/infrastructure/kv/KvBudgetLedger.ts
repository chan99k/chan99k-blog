import { costOfTurns } from "../../domain/budget/BudgetPolicy";
import type { BudgetLedger } from "../../application/ports";
import { addTally, countTally } from "./counters";

const BUDGET_TTL_SEC = 32 * 86400;

/**
 * 전 키 합산 전역 월 접두사. 초대별 집계(tallyPrefix)와 같은 이유로 값이 아니라
 * 키를 쌓는다 — 여기가 마지막 방어선이라 lost update를 허용할 수 없다.
 */
export function budgetPrefix(now: Date): string {
  return `budget:${now.toISOString().slice(0, 7)}:`;
}

export function kvBudgetLedger(counters: KVNamespace): BudgetLedger {
  return {
    spent: async (now) => costOfTurns(await countTally(counters, budgetPrefix(now))),
    // 예산은 환불하지 않으므로 영수증을 버린다. 누적은 onComplete에서만 불리고,
    // 그 시점이면 모델이 이미 토큰을 만든 뒤라 되돌릴 지출이 없다.
    accrue: async (now) => void (await addTally(counters, budgetPrefix(now), BUDGET_TTL_SEC)),
  };
}
