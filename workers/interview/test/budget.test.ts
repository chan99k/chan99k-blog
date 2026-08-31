import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import {
  COST_PER_TURN_KRW,
  MONTHLY_BUDGET_KRW,
  isBudgetExhausted,
} from "../src/domain/budget/BudgetPolicy";
import { budgetPrefix, kvBudgetLedger } from "../src/infrastructure/kv/KvBudgetLedger";

const NOW = new Date("2026-07-17T00:00:00Z");

async function clearBudget(now: Date): Promise<void> {
  const { keys } = await env.COUNTERS.list({ prefix: budgetPrefix(now) });
  await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
}

describe("budget (계층4)", () => {
  beforeEach(async () => {
    await clearBudget(NOW);
  });

  it("누적이 상한 미만이면 소진되지 않았다", () => {
    expect(isBudgetExhausted(14975)).toBe(false);
  });

  it("누적이 상한(15000)에 도달하면 소진이다 (경계값)", () => {
    expect(isBudgetExhausted(15000)).toBe(true);
    expect(isBudgetExhausted(15001)).toBe(true);
  });

  it("집계가 없으면 0을 읽는다", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    expect(await ledger.spent(NOW)).toBe(0);
  });

  it("accrue는 턴당 25원을 누적한다 (누적 정확성)", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    await ledger.accrue(NOW);
    await ledger.accrue(NOW);
    expect(await ledger.spent(NOW)).toBe(2 * COST_PER_TURN_KRW);
  });

  /**
   * 회귀 방지 — 전역 월 예산은 마지막 방어선이라 lost update를 허용할 수 없다.
   * 초대별 집계와 같은 구현을 공유했기 때문에 2026-08-31에 두 겹이 함께 뚫렸다.
   */
  it("동시에 누적해도 금액이 유실되지 않는다 (lost update 방지)", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    await Promise.all(Array.from({ length: 20 }, () => ledger.accrue(NOW)));
    expect(await ledger.spent(NOW)).toBe(20 * COST_PER_TURN_KRW);
  });

  it("월이 다르면 집계가 섞이지 않는다", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    const nextMonth = new Date("2026-08-17T00:00:00Z");
    await clearBudget(nextMonth);
    await ledger.accrue(NOW);
    expect(await ledger.spent(nextMonth)).toBe(0);
    await clearBudget(nextMonth);
  });

  it("상한에 도달할 만큼 쌓이면 소진으로 판정된다", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    const turnsToExhaust = MONTHLY_BUDGET_KRW / COST_PER_TURN_KRW;
    const prefix = budgetPrefix(NOW);
    await Promise.all(
      Array.from({ length: turnsToExhaust }, (_, i) =>
        env.COUNTERS.put(`${prefix}seed-${i}`, "1"),
      ),
    );
    expect(isBudgetExhausted(await ledger.spent(NOW))).toBe(true);
  });

  it("budgetPrefix는 전 키 합산 전역 월 접두사다", () => {
    expect(budgetPrefix(NOW)).toBe("budget:2026-07:");
  });
});
