import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { SessionRecordStore } from "../src/application/ports";
import type { SessionRecord, StoredReport } from "../src/domain/interview/SessionRecord";
import { kvDrillStore } from "../src/infrastructure/kv/KvDrillStore";
import { kvSessionRecordStore } from "../src/infrastructure/kv/KvSessionRecordStore";
import { kvSessionStore } from "../src/infrastructure/kv/KvSessionStore";
import { memorySessionRecordStore } from "../src/infrastructure/memory/MemorySessionRecordStore";
import { newSession } from "../src/domain/interview/Session";

const record = (keyId: string, sessionId: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  schemaVersion: 1,
  sessionId,
  keyId,
  questionId: "java-gc-pause",
  startedAt: "2026-12-02T01:00:00.000Z",
  endedAt: "2026-12-02T01:20:00.000Z",
  turnCount: 3,
  transcriptKey: null,
  reportKey: null,
  candidateKeys: [],
  deletedAt: null,
  ...over,
});

const report = (sessionId: string): StoredReport => ({
  schemaVersion: 1,
  sessionId,
  date: "2026-12-02",
  question: "질문",
  summary: "a",
  strengths: "b",
  weaknesses: "c",
  next: "d",
  candidateKeys: [],
});

// 두 어댑터가 같은 계약을 지키는지 같은 케이스로 본다. 유스케이스 테스트는 in-memory 로
// 돌므로, 둘이 어긋나면 그 테스트의 통과가 KV 에서의 동작을 말해 주지 못한다
describe.each<[string, (tag: string) => { store: SessionRecordStore; me: string; other: string }]>([
  ["KvSessionRecordStore", (tag) => ({ store: kvSessionRecordStore(env.DRILLS), me: `owner:${tag}`, other: `owner:${tag}-other` })],
  ["MemorySessionRecordStore", (tag) => ({ store: memorySessionRecordStore(), me: `owner:${tag}`, other: `owner:${tag}-other` })],
])("%s", (_name, make) => {
  it("기록을 저장하고 주체와 세션 id 로 찾는다", async () => {
    const { store, me, other } = make("find");
    await store.saveRecord(record(me, "s1"));
    expect(await store.findRecord(me, "s1")).toEqual(record(me, "s1"));
    expect(await store.findRecord(other, "s1")).toBeNull();
    expect(await store.findRecord(me, "s2")).toBeNull();
  });

  it("목록은 그 주체의 기록만 돌려준다", async () => {
    const { store, me, other } = make("list");
    await store.saveRecord(record(me, "s1"));
    await store.saveRecord(record(me, "s2"));
    await store.saveRecord(record(other, "s3"));
    expect((await store.listRecords(me)).map((r) => r.sessionId).sort()).toEqual(["s1", "s2"]);
  });

  it("원문과 리포트를 저장하면 키를 돌려주고 그 키로 읽는다", async () => {
    const { store, me } = make("archive");
    const of = { keyId: me, sessionId: "s1" };
    const messages = [{ role: "assistant" as const, content: "질문" }];
    const tKey = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages });
    const rKey = await store.saveReport(me, report("s1"));
    expect(tKey).not.toBe(rKey);
    expect((await store.readTranscript(of, tKey))?.messages).toEqual(messages);
    expect(await store.readReport(of, rKey)).toEqual(report("s1"));
  });

  it("remove 는 그 키 하나만 지우고, 없는 키에도 성공한다", async () => {
    const { store, me, other } = make("remove");
    const s1 = { keyId: me, sessionId: "s1" };
    const mine = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages: [] });
    const mine2 = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s2", messages: [] });
    const theirs = await store.saveTranscript(other, { schemaVersion: 1, sessionId: "s1", messages: [] });
    const mineReport = await store.saveReport(me, report("s1"));

    await store.remove(s1, mine);
    await store.remove(s1, mine);

    expect(await store.readTranscript(s1, mine)).toBeNull();
    expect(await store.readTranscript({ keyId: me, sessionId: "s2" }, mine2)).not.toBeNull();
    expect(await store.readTranscript({ keyId: other, sessionId: "s1" }, theirs)).not.toBeNull();
    expect(await store.readReport(s1, mineReport)).not.toBeNull();
  });

  it("그 세션의 원문이나 리포트가 아닌 키는 읽기도 지우기도 거부한다", async () => {
    const { store, me, other } = make("guard");
    const s1 = { keyId: me, sessionId: "s1" };
    await store.saveRecord(record(me, "s1"));
    const mine = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages: [] });
    const mineReport = await store.saveReport(me, report("s1"));
    const mine2 = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s2", messages: [] });
    const theirs = await store.saveTranscript(other, { schemaVersion: 1, sessionId: "s1", messages: [] });

    // 다른 종류의 키
    await expect(store.remove(s1, `session:${me}:s1`)).rejects.toThrow();
    await expect(store.remove(s1, `drill:${me}:2026-09-23`)).rejects.toThrow();
    await expect(store.remove(s1, `stuck:${me}:2026-09-23:02`)).rejects.toThrow();
    await expect(store.remove(s1, "")).rejects.toThrow();
    // 접두사는 맞지만 다른 세션, 다른 주체의 것
    await expect(store.remove(s1, mine2)).rejects.toThrow();
    await expect(store.remove(s1, theirs)).rejects.toThrow();
    await expect(store.readTranscript(s1, mine2)).rejects.toThrow();
    await expect(store.readTranscript(s1, theirs)).rejects.toThrow();
    // 종류가 엇갈린 키
    await expect(store.readTranscript(s1, mineReport)).rejects.toThrow();
    await expect(store.readReport(s1, mine)).rejects.toThrow();

    expect(await store.findRecord(me, "s1")).not.toBeNull();
    expect(await store.readTranscript({ keyId: me, sessionId: "s2" }, mine2)).not.toBeNull();
    expect(await store.readTranscript({ keyId: other, sessionId: "s1" }, theirs)).not.toBeNull();
  });
});

describe("KvSessionRecordStore 와 같은 네임스페이스의 다른 기록", () => {
  it("만료를 걸지 않는다", async () => {
    const me = "owner:ttl";
    const store = kvSessionRecordStore(env.DRILLS);
    await store.saveRecord(record(me, "s1"));
    const tKey = await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages: [] });
    const rKey = await store.saveReport(me, report("s1"));
    const { keys } = await env.DRILLS.list({ prefix: "" });
    for (const name of [`session:${me}:s1`, tKey, rKey]) {
      const found = keys.find((k: { name: string }) => k.name === name);
      expect(found, name).toBeDefined();
      expect((found as { expiration?: number }).expiration, name).toBeUndefined();
    }
  });

  it("세션 기록 목록에 오늘의 질문 기록이 섞이지 않고, 막힘 기록 목록에 세션 기록이 섞이지 않는다", async () => {
    const me = "owner:mixed";
    const store = kvSessionRecordStore(env.DRILLS);
    const drills = kvDrillStore(env.DRILLS);
    await store.saveRecord(record(me, "s1"));
    await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages: [] });
    await drills.saveStuck({
      schemaVersion: 1,
      id: "id",
      keyId: me,
      date: "2026-09-23",
      postSlug: "a",
      turn: 2,
      question: "q",
      answer: "a",
      selfReport: null,
      modelVerdict: null,
      modelReason: null,
      createdAt: "2026-09-23T00:00:00Z",
    });
    expect(await store.listRecords(me)).toHaveLength(1);
    expect((await drills.listAllStuck(me)).map((s) => s.date)).toEqual(["2026-09-23"]);
  });
});

describe("KvDrillStore.listAllStuck", () => {
  it("여러 달의 기록을 (date, turn) 순으로 돌려주고 접두사가 겹치는 다른 주체는 뺀다", async () => {
    const drills = kvDrillStore(env.DRILLS);
    const base = {
      schemaVersion: 1 as const,
      id: "id",
      postSlug: "a",
      question: "q",
      answer: "a",
      selfReport: null,
      modelVerdict: null,
      modelReason: null,
      createdAt: "x",
    };
    await drills.saveStuck({ ...base, keyId: "owner:all", date: "2026-10-02", turn: 2 });
    await drills.saveStuck({ ...base, keyId: "owner:all", date: "2026-09-23", turn: 3 });
    await drills.saveStuck({ ...base, keyId: "owner:all", date: "2026-09-23", turn: 2 });
    await drills.saveStuck({ ...base, keyId: "owner:allx", date: "2026-09-01", turn: 2 });
    const all = await drills.listAllStuck("owner:all");
    expect(all.map((s) => `${s.date}#${s.turn}`)).toEqual(["2026-09-23#2", "2026-09-23#3", "2026-10-02#2"]);
  });
});

describe("KvSessionStore.remove", () => {
  it("그 세션만 지우고 없는 세션에도 성공한다", async () => {
    const sessions = kvSessionStore(env.SESSIONS);
    await sessions.save(newSession("rm-1", "owner:x", "2026-12-02T00:00:00.000Z"));
    await sessions.save(newSession("rm-2", "owner:x", "2026-12-02T00:00:00.000Z"));
    await sessions.remove("rm-1");
    await sessions.remove("rm-1");
    expect(await sessions.find("rm-1")).toBeNull();
    expect(await sessions.find("rm-2")).not.toBeNull();
  });
});
