import { accrueTurn } from "../../domain/budget/BudgetPolicy";
import type { BudgetLedger } from "../../application/ports";
import { readCounter } from "./counters";

const BUDGET_TTL_SEC = 32 * 86400;

/** 전 키 합산 전역 월 키 */
export function budgetName(now: Date): string {
  return `global:budget:${now.toISOString().slice(0, 7)}`;
}

export function kvBudgetLedger(counters: KVNamespace): BudgetLedger {
  return {
    spent: (now) => readCounter(counters, budgetName(now)),
    accrue: async (now) => {
      const name = budgetName(now);
      const next = accrueTurn(await readCounter(counters, name));
      await counters.put(name, String(next), { expirationTtl: BUDGET_TTL_SEC });
    },
  };
}
