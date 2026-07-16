import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { getKey, getSession, putSession, incrCounter, getCounter } from "../src/lib/kv";
import type { SessionState } from "../src/types";

describe("kv", () => {
  it("returns null for a missing key", async () => {
    expect(await getKey(env, "nope")).toBeNull();
  });

  it("reads a seeded key record", async () => {
    await env.KEYS.put(
      "admin-1",
      JSON.stringify({ key: "admin-1", tier: "sonnet", dailyLimit: 20, monthlyLimit: 150 }),
    );
    const rec = await getKey(env, "admin-1");
    expect(rec?.tier).toBe("sonnet");
    expect(rec?.dailyLimit).toBe(20);
  });

  it("round-trips a session", async () => {
    const s: SessionState = {
      sessionId: "s1", key: "admin-1", phase: 1, turnCount: 0, messages: [], startedAt: "t",
    };
    await putSession(env, s);
    expect((await getSession(env, "s1"))?.turnCount).toBe(0);
  });

  it("increments a counter from zero", async () => {
    expect(await incrCounter(env, "day:admin-1:2026-07-16", 86400)).toBe(1);
    expect(await incrCounter(env, "day:admin-1:2026-07-16", 86400)).toBe(2);
    expect(await getCounter(env, "day:admin-1:2026-07-16")).toBe(2);
  });
});
