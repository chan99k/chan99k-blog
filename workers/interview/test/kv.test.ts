import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { OwnerKeyRecord } from "../src/domain/access/KeyRecord";
import type { Session } from "../src/domain/interview/Session";
import { tallyPrefix, ttlUntil } from "../src/infrastructure/kv/counters";
import { kvKeyStore } from "../src/infrastructure/kv/KvKeyStore";
import { kvSessionStore } from "../src/infrastructure/kv/KvSessionStore";
import { kvUsageCounter } from "../src/infrastructure/kv/KvUsageCounter";

const NOW = new Date("2026-08-15T00:00:00Z");

describe("kv adapters", () => {
  it("returns null for a missing key", async () => {
    expect(await kvKeyStore(env.KEYS).find("nope")).toBeNull();
  });

  it("reviewer 레코드를 왕복 저장한다", async () => {
    const store = kvKeyStore(env.KEYS);
    await env.KEYS.put(
      "invite:a",
      JSON.stringify({
        role: "reviewer", key: "invite:a", tier: "sonnet", company: "회사",
        totalLimit: 15, expiresAt: "2026-09-05T00:00:00Z", issuedAt: "2026-08-15T00:00:00Z",
      }),
    );
    const rec = await store.find("invite:a");
    expect(rec?.role).toBe("reviewer");
    expect(rec && "company" in rec && rec.company).toBe("회사");
  });

  it("owner 레코드를 저장하고 다시 읽는다", async () => {
    const store = kvKeyStore(env.KEYS);
    const owner: OwnerKeyRecord = { role: "owner", key: "owner:x", tier: "sonnet" };
    await store.save(owner);
    expect(await store.find("owner:x")).toEqual(owner);
  });

  it("round-trips a session", async () => {
    const store = kvSessionStore(env.SESSIONS);
    const s: Session = {
      sessionId: "s1", key: "owner:x", phase: 1, turnCount: 0, messages: [], startedAt: "t",
    };
    await store.save(s);
    expect((await store.find("s1"))?.turnCount).toBe(0);
  });

  it("tallyPrefix는 키별 턴이 모이는 접두사다", () => {
    expect(tallyPrefix("invite:a")).toBe("turn:invite:a:");
  });

  it("ttlUntil은 만료보다 하루 더 붙잡는다 (집계가 먼저 증발해 잔여가 되살아나는 것 방지)", () => {
    const inTenDays = new Date(NOW.getTime() + 10 * 86400_000);
    expect(ttlUntil(inTenDays, NOW)).toBe(11 * 86400);
  });

  it("ttlUntil은 이미 지난 시각에도 KV 하한(60초) 아래로 내려가지 않는다", () => {
    expect(ttlUntil(new Date(NOW.getTime() - 999 * 86400_000), NOW)).toBe(60);
  });

  it("UsageCounter가 총량을 읽고 소비한다", async () => {
    const usage = kvUsageCounter(env.COUNTERS);
    expect(await usage.read("invite:usage-1")).toEqual({ total: 0 });
    await usage.consume("invite:usage-1", new Date(Date.now() + 86400_000));
    expect(await usage.read("invite:usage-1")).toEqual({ total: 1 });
  });

  /**
   * 회귀 방지 — 2026-08-31 실측에서 병렬 20턴이 카운터 1로 기록됐다.
   * 값을 read → +1 → put 하면 동시 요청이 같은 낡은 값을 덮어써 증가가 사라진다.
   * 이 테스트가 깨지면 비용 상한(ADR-024)이 다시 새는 것이다.
   */
  it("동시에 소비해도 턴이 유실되지 않는다 (lost update 방지)", async () => {
    const usage = kvUsageCounter(env.COUNTERS);
    const retainUntil = new Date(Date.now() + 86400_000);
    await Promise.all(
      Array.from({ length: 20 }, () => usage.consume("invite:usage-race", retainUntil)),
    );
    expect(await usage.read("invite:usage-race")).toEqual({ total: 20 });
  });

  it("다른 키의 턴을 함께 세지 않는다 (접두사 격리)", async () => {
    const usage = kvUsageCounter(env.COUNTERS);
    const retainUntil = new Date(Date.now() + 86400_000);
    await usage.consume("invite:iso-a", retainUntil);
    await usage.consume("invite:iso-b", retainUntil);
    await usage.consume("invite:iso-b", retainUntil);
    expect(await usage.read("invite:iso-a")).toEqual({ total: 1 });
    expect(await usage.read("invite:iso-b")).toEqual({ total: 2 });
  });
});

describe("kvUsageCounter 환불", () => {
  // 예전 한도 미들웨어 테스트(test/http/rate-limit.test.ts)에 있던 것을 어댑터 단위로 옮겼다(C9K-487).
  // 환불은 영수증 하나만 지운다. 접두사에서 아무 키나 지우면 남의 턴을 지운다(backend.md, ADR-041)
  it("환불은 그 영수증만 되돌리고 다른 초대 링크의 집계를 건드리지 않는다", async () => {
    const usage = kvUsageCounter(env.COUNTERS);
    const until = new Date(Date.now() + 86400_000);
    await usage.consume("invite:bystander-kv", until);
    const mine = await usage.consume("invite:refund-kv", until);
    await usage.consume("invite:refund-kv", until);

    await usage.release(mine);
    await usage.release(mine);

    expect((await usage.read("invite:refund-kv")).total).toBe(1);
    expect((await usage.read("invite:bystander-kv")).total).toBe(1);
  });
});
