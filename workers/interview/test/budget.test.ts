import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { isBudgetExhausted } from "../src/domain/budget/BudgetPolicy";
import { budgetName, kvBudgetLedger } from "../src/infrastructure/kv/KvBudgetLedger";

const NOW = new Date("2026-07-17T00:00:00Z");

describe("budget (계층4)", () => {
  beforeEach(async () => {
    await env.COUNTERS.delete(budgetName(NOW));
  });

  it("누적이 상한 미만이면 소진되지 않았다", () => {
    expect(isBudgetExhausted(14975)).toBe(false);
  });

  it("누적이 상한(15000)에 도달하면 소진이다 (경계값)", () => {
    expect(isBudgetExhausted(15000)).toBe(true);
    expect(isBudgetExhausted(15001)).toBe(true);
  });

  it("카운터가 없으면 0을 읽는다", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    expect(await ledger.spent(NOW)).toBe(0);
  });

  it("accrue는 턴당 25원을 누적한다 (누적 정확성)", async () => {
    const ledger = kvBudgetLedger(env.COUNTERS);
    await ledger.accrue(NOW);
    await ledger.accrue(NOW);
    expect(await ledger.spent(NOW)).toBe(50);
    expect(await env.COUNTERS.get(budgetName(NOW))).toBe("50");
  });

  it("budgetName은 전 키 합산 전역 월 키다", () => {
    expect(budgetName(NOW)).toBe("global:budget:2026-07");
  });
});
