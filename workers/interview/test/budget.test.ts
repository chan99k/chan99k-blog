import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { budgetKey, checkBudget, addCost } from "../src/lib/budget";

const NOW = new Date("2026-07-17T00:00:00Z");

describe("budget (계층4)", () => {
  beforeEach(async () => {
    await env.COUNTERS.delete(budgetKey(NOW));
  });

  it("누적이 상한 미만이면 통과한다", async () => {
    await env.COUNTERS.put(budgetKey(NOW), "14975");
    await expect(checkBudget(env, NOW)).resolves.toBeUndefined();
  });

  it("누적이 상한(15000)에 도달하면 503 BUDGET_EXCEEDED (경계값)", async () => {
    await env.COUNTERS.put(budgetKey(NOW), "15000");
    await expect(checkBudget(env, NOW)).rejects.toMatchObject({
      code: "BUDGET_EXCEEDED",
      status: 503,
    });
  });

  it("카운터가 없으면(0) 통과한다", async () => {
    await expect(checkBudget(env, NOW)).resolves.toBeUndefined();
  });

  it("addCost는 턴당 25원을 누적한다 (누적 정확성)", async () => {
    await addCost(env, NOW);
    await addCost(env, NOW);
    expect(await env.COUNTERS.get(budgetKey(NOW))).toBe("50");
  });

  it("budgetKey는 전 키 합산 전역 월 키다", () => {
    expect(budgetKey(NOW)).toBe("global:budget:2026-07");
  });
});
