import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import {
  CHAT_BUDGET_KRW,
  COST_PER_TURN_KRW,
  INTERVIEW_BUDGET_KRW,
  MONTHLY_BUDGET_KRW,
  costOfUsage,
  crossedAlerts,
  canReserve,
  chatCeiling,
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

  it("면접 몫은 5,000원이고 채팅 몫과 합쳐 월 상한 15,000원이다 (ADR-045 결정 6)", () => {
    expect(INTERVIEW_BUDGET_KRW + CHAT_BUDGET_KRW).toBe(MONTHLY_BUDGET_KRW);
  });

  it("면접 누적이 면접 몫 미만이면 소진되지 않았다", () => {
    expect(isBudgetExhausted(INTERVIEW_BUDGET_KRW - COST_PER_TURN_KRW)).toBe(false);
  });

  it("면접 누적이 면접 몫(5000)에 도달하면 소진이다 (경계값)", () => {
    expect(isBudgetExhausted(5000)).toBe(true);
    expect(isBudgetExhausted(5001)).toBe(true);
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

describe("채팅 몫과 실제 토큰 비용 (ADR-045 결정 6)", () => {
  it("채팅 몫은 잡아 둘 금액까지 더해 10,000원을 넘으면 막는다 (경계값)", () => {
    expect(canReserve(9750, 250, chatCeiling(0))).toBe(true);
    expect(canReserve(9751, 250, chatCeiling(0))).toBe(false);
  });

  it("면접이 몫을 다 써도 채팅 몫은 남는다 (채팅 몫을 먼저 지킨다)", () => {
    expect(chatCeiling(INTERVIEW_BUDGET_KRW)).toBe(CHAT_BUDGET_KRW);
  });

  it("면접이 몫을 넘겨 쓰면 그만큼 채팅 상한이 줄어 합계 15,000원을 지킨다", () => {
    expect(chatCeiling(6000)).toBe(9000);
    expect(chatCeiling(20000)).toBe(0);
  });

  it("비용은 실제 토큰 수에 단가를 곱한 값이다 (입력 2달러, 출력 10달러, 1,400원 가정)", () => {
    // 입력 100만 = 2달러 = 2,800원, 출력 100만 = 10달러 = 14,000원
    expect(costOfUsage({ input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(2800);
    expect(costOfUsage({ input: 0, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })).toBe(14000);
    expect(costOfUsage({ input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 0 })).toBe(280);
    expect(costOfUsage({ input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000 })).toBe(3500);
  });

  it("작은 턴도 0원이 되지 않게 소수 둘째 자리에서 올리고, 이상한 값은 0 으로 본다", () => {
    expect(costOfUsage({ input: 1, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(0.01);
    expect(costOfUsage({ input: -5, output: Number.NaN, cacheRead: 0, cacheWrite: 0 })).toBe(0);
  });

  it("80%와 100%를 처음 넘을 때만 알린다", () => {
    expect(crossedAlerts(10000, 7900, 8000)).toEqual([0.8]);
    expect(crossedAlerts(10000, 8000, 8100)).toEqual([]);
    expect(crossedAlerts(10000, 7000, 10000)).toEqual([0.8, 1]);
    expect(crossedAlerts(10000, 9999, 10000)).toEqual([1]);
  });
});
