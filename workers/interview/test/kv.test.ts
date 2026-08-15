import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { Session } from "../src/domain/interview/Session";
import { counterName, incrementCounter, readCounter } from "../src/infrastructure/kv/counters";
import { kvKeyStore } from "../src/infrastructure/kv/KvKeyStore";
import { kvSessionStore } from "../src/infrastructure/kv/KvSessionStore";
import { kvUsageCounter } from "../src/infrastructure/kv/KvUsageCounter";

const NOW = new Date("2026-07-16T09:00:00Z");

describe("kv adapters", () => {
  it("returns null for a missing key", async () => {
    expect(await kvKeyStore(env.KEYS).find("nope")).toBeNull();
  });

  it("reads a seeded key record", async () => {
    await env.KEYS.put(
      "admin-1",
      JSON.stringify({ key: "admin-1", tier: "sonnet", dailyLimit: 20, monthlyLimit: 150 }),
    );
    const rec = await kvKeyStore(env.KEYS).find("admin-1");
    expect(rec?.tier).toBe("sonnet");
    expect(rec?.dailyLimit).toBe(20);
  });

  it("round-trips a session", async () => {
    const store = kvSessionStore(env.SESSIONS);
    const s: Session = {
      sessionId: "s1", key: "admin-1", phase: 1, turnCount: 0, messages: [], startedAt: "t",
    };
    await store.save(s);
    expect((await store.find("s1"))?.turnCount).toBe(0);
  });

  it("increments a counter from zero", async () => {
    const name = counterName("day", "admin-1", NOW);
    expect(await incrementCounter(env.COUNTERS, name, 86400)).toBe(1);
    expect(await incrementCounter(env.COUNTERS, name, 86400)).toBe(2);
    expect(await readCounter(env.COUNTERS, name)).toBe(2);
  });

  it("counterName은 윈도우별 시간 접미사를 붙인다", () => {
    expect(counterName("day", "admin-1", NOW)).toBe("day:admin-1:2026-07-16");
    expect(counterName("month", "admin-1", NOW)).toBe("month:admin-1:2026-07");
  });

  it("UsageCounter가 두 윈도우를 함께 읽고 소비한다", async () => {
    const usage = kvUsageCounter(env.COUNTERS);
    expect(await usage.read("usage-1", NOW)).toEqual({ day: 0, month: 0 });
    await usage.consume("usage-1", ["day", "month"], NOW);
    expect(await usage.read("usage-1", NOW)).toEqual({ day: 1, month: 1 });
  });
});
