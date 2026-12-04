import { describe, expect, it } from "vitest";
import { consumeTurnAllowance } from "../../src/application/usecases/ConsumeTurnAllowance";
import type { KeyStore, UsageCounter } from "../../src/application/ports";
import type { KeyRecord, OwnerKeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";

const REVIEWER: ReviewerKeyRecord = {
  role: "reviewer",
  key: "key-1",
  tier: "sonnet",
  company: "acme",
  totalLimit: 15,
  expiresAt: "2999-01-01T00:00:00.000Z",
  issuedAt: "2020-01-01T00:00:00.000Z",
};

const OWNER: OwnerKeyRecord = { role: "owner", key: "owner:me", tier: "sonnet" };

const now = new Date("2026-01-01T00:00:00.000Z");

function inMemoryKeyStore(record: KeyRecord | null): KeyStore {
  const store = new Map<string, KeyRecord>(record ? [[record.key, record]] : []);
  return {
    async find(key) {
      return store.get(key) ?? null;
    },
    async save(updated) {
      store.set(updated.key, updated);
    },
  };
}

// total 고정값을 돌려주고, read/consume/release 호출 횟수를 센다.
// consumeTurnAllowance가 두 번째 읽기를 하면 이 카운트로 드러난다.
function fixedUsageCounter(total: number) {
  const calls = { read: 0, consume: 0, release: 0 };
  const usage: UsageCounter = {
    async read() {
      calls.read += 1;
      return { total };
    },
    async consume() {
      calls.consume += 1;
      return "receipt-1";
    },
    async release() {
      calls.release += 1;
    },
  };
  return { usage, calls };
}

// owner 경로는 카운터를 읽지도 쓰지도 않아야 한다. 불리면 즉시 던져서 그 사실을 증명한다.
function throwingUsageCounter(): UsageCounter {
  return {
    async read() {
      throw new Error("owner 경로에서 usage.read가 호출되었다");
    },
    async consume() {
      throw new Error("owner 경로에서 usage.consume이 호출되었다");
    },
    async release() {
      throw new Error("owner 경로에서 usage.release가 호출되었다");
    },
  };
}

describe("consumeTurnAllowance", () => {
  it("reviewer: 영수증과 이번 턴을 뺀 잔여를 돌려준다", async () => {
    const used = 6;
    const keys = inMemoryKeyStore(REVIEWER);
    const { usage, calls } = fixedUsageCounter(used);

    const result = await consumeTurnAllowance({ keys, usage }, REVIEWER.key, now);

    expect(result).toEqual({
      receipt: "receipt-1",
      turnsRemaining: REVIEWER.totalLimit - used - 1,
    });
    expect(calls.consume).toBe(1);
    expect(calls.read).toBe(1);
  });

  it("reviewer: 마지막 허용 턴이면 잔여 0", async () => {
    const used = REVIEWER.totalLimit - 1;
    const keys = inMemoryKeyStore(REVIEWER);
    const { usage } = fixedUsageCounter(used);

    const result = await consumeTurnAllowance({ keys, usage }, REVIEWER.key, now);

    expect(result).toEqual({ receipt: "receipt-1", turnsRemaining: 0 });
  });

  it("reviewer: 한도에 닿았으면 429 RATE_LIMITED, 소비하지 않는다", async () => {
    const used = REVIEWER.totalLimit;
    const keys = inMemoryKeyStore(REVIEWER);
    const { usage, calls } = fixedUsageCounter(used);

    await expect(consumeTurnAllowance({ keys, usage }, REVIEWER.key, now)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      details: { reason: "exhausted" },
    });
    expect(calls.consume).toBe(0);
  });

  it("reviewer: 회수와 만료도 사유를 details 에 싣는다(화면이 문구 비교 없이 가른다)", async () => {
    const revoked = inMemoryKeyStore({ ...REVIEWER, revoked: true });
    await expect(
      consumeTurnAllowance({ keys: revoked, usage: fixedUsageCounter(0).usage }, REVIEWER.key, now),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", details: { reason: "revoked" } });

    const expired = inMemoryKeyStore({ ...REVIEWER, expiresAt: "2025-01-01T00:00:00.000Z" });
    await expect(
      consumeTurnAllowance({ keys: expired, usage: fixedUsageCounter(0).usage }, REVIEWER.key, now),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", details: { reason: "expired" } });
  });

  it("owner: null, 카운터를 읽지도 쓰지도 않는다", async () => {
    const keys = inMemoryKeyStore(OWNER);
    const usage = throwingUsageCounter();

    const result = await consumeTurnAllowance({ keys, usage }, OWNER.key, now);

    expect(result).toBeNull();
  });

  it("키 레코드가 없으면 401 INVALID_KEY", async () => {
    const keys = inMemoryKeyStore(null);
    const { usage } = fixedUsageCounter(0);

    await expect(consumeTurnAllowance({ keys, usage }, "ghost:none", now)).rejects.toMatchObject({
      code: "INVALID_KEY",
      status: 401,
    });
  });
});
