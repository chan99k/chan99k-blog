import { describe, expect, it } from "vitest";
import { verifyInvite } from "../../src/application/usecases/VerifyInvite";
import type { InviteTokenReader, KeyStore, UsageCounter } from "../../src/application/ports";
import type { ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";

const TOKEN = "invite-token-1";

function fixedRecord(totalLimit: number): ReviewerKeyRecord {
  return {
    role: "reviewer",
    key: "key-1",
    tier: "sonnet",
    company: "acme",
    totalLimit,
    expiresAt: "2999-01-01T00:00:00.000Z",
    issuedAt: "2020-01-01T00:00:00.000Z",
  };
}

function inMemoryKeyStore(record: ReviewerKeyRecord): KeyStore {
  const store = new Map<string, ReviewerKeyRecord>([[record.key, record]]);
  return {
    async find(key) {
      return store.get(key) ?? null;
    },
    async save(updated) {
      store.set(updated.key, updated as ReviewerKeyRecord);
    },
  };
}

function inMemoryInviteReader(record: ReviewerKeyRecord): InviteTokenReader {
  return {
    async read(token) {
      return token === TOKEN ? record.key : null;
    },
  };
}

function fixedUsageCounter(total: number): UsageCounter {
  const used = new Map<string, number>([["key-1", total]]);
  return {
    async read(key) {
      return { total: used.get(key) ?? 0 };
    },
    async consume() {
      return "receipt";
    },
    async release() {},
  };
}

describe("verifyInvite turnsRemaining", () => {
  it("사용 0 -> turnsRemaining 은 totalLimit 과 같다", async () => {
    const totalLimit = 15;
    const record = fixedRecord(totalLimit);
    const keys = inMemoryKeyStore(record);
    const invites = inMemoryInviteReader(record);
    const usage = fixedUsageCounter(0);

    const result = await verifyInvite({ keys, invites, usage }, TOKEN, new Date());

    expect(result.turnsRemaining).toBe(totalLimit);
  });

  it("일부 사용 -> turnsRemaining 은 totalLimit - used 와 같다", async () => {
    const totalLimit = 15;
    const used = 6;
    const record = fixedRecord(totalLimit);
    const keys = inMemoryKeyStore(record);
    const invites = inMemoryInviteReader(record);
    const usage = fixedUsageCounter(used);

    const result = await verifyInvite({ keys, invites, usage }, TOKEN, new Date());

    expect(result.turnsRemaining).toBe(totalLimit - used);
  });

  it("한도 초과 집계 -> turnsRemaining 은 0 이다 (음수로 내려가지 않는다)", async () => {
    const totalLimit = 15;
    const used = 20;
    const record = fixedRecord(totalLimit);
    const keys = inMemoryKeyStore(record);
    const invites = inMemoryInviteReader(record);
    const usage = fixedUsageCounter(used);

    const result = await verifyInvite({ keys, invites, usage }, TOKEN, new Date());

    expect(result.turnsRemaining).toBe(0);
  });
});
