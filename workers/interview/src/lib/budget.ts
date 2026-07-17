import { AppError, type Env } from "../types";

const BUDGET_LIMIT_KRW = 15000;
const COST_PER_TURN_KRW = 25; // MVP Sonnet 단일 정액 근사. Phase 3 tier 분기 시 토큰 비례로 대체
const BUDGET_TTL = 32 * 86400;

export function budgetKey(now: Date): string {
  return `global:budget:${now.toISOString().slice(0, 7)}`;
}

export async function checkBudget(env: Env, now = new Date()): Promise<void> {
  const spent = Number((await env.COUNTERS.get(budgetKey(now))) ?? "0");
  if (spent >= BUDGET_LIMIT_KRW) {
    throw new AppError("BUDGET_EXCEEDED", 503, "월 전역 예산 상한에 도달했습니다");
  }
}

export async function addCost(env: Env, now = new Date()): Promise<void> {
  const key = budgetKey(now);
  const spent = Number((await env.COUNTERS.get(key)) ?? "0");
  await env.COUNTERS.put(key, String(spent + COST_PER_TURN_KRW), { expirationTtl: BUDGET_TTL });
}
