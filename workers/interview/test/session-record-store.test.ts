import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { SessionRecordStore } from "../src/application/ports";
import { KNOWN_TOPIC_VALUES, type SessionRecord, type StoredReport } from "../src/domain/interview/SessionRecord";
import { INTERVIEW_QUESTIONS } from "../src/domain/interview/Question";
import { newSession } from "../src/domain/interview/Session";
import { kvDrillStore } from "../src/infrastructure/kv/KvDrillStore";
import {
  FALLBACK_BATCH,
  KV_METADATA_LIMIT_BYTES,
  LIST_QUESTION_CHARS,
  LIST_TOPIC_CHARS,
  kvSessionRecordStore,
  listMetaOf,
  readMeta,
  readRecordForList,
  truncateQuestion,
} from "../src/infrastructure/kv/KvSessionRecordStore";
import { kvSessionStore } from "../src/infrastructure/kv/KvSessionStore";
import { memorySessionRecordStore } from "../src/infrastructure/memory/MemorySessionRecordStore";

const record = (keyId: string, sessionId: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  schemaVersion: 1,
  sessionId,
  keyId,
  questionId: "java-gc-pause",
  question: "GC 로그에서 Full GC가 반복됩니다",
  topic: "java",
  startedAt: "2026-12-02T01:00:00.000Z",
  endedAt: "2026-12-02T01:20:00.000Z",
  turnCount: 3,
  hasTranscript: true,
  hasReport: true,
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
});

/** 목록의 요약만 꺼낸다. 건너뛴 기록은 따로 보는 테스트가 있다 */
const listOf = async (store: SessionRecordStore, keyId: string) => (await store.listSummaries(keyId)).summaries;

interface Harness {
  store: SessionRecordStore;
  me: string;
  other: string;
  /** 어댑터를 거치지 않고 값과 metadata 를 직접 넣는다. 깨진 데이터를 만드는 데 쓴다 */
  putRaw(key: string, value: string, metadata?: unknown): Promise<void>;
  /** 기록을 읽은 횟수. 목록이 기록을 하나씩 읽지 않는지 보는 데 쓴다 */
  recordGets(): number;
}

function kvHarness(tag: string): Harness {
  let gets = 0;
  // get 만 세고 나머지는 그대로 넘긴다
  const counting = new Proxy(env.DRILLS, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (prop === "get") {
        return (...args: unknown[]) => {
          if (String(args[0]).startsWith("session:")) gets += 1;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as KVNamespace;
  return {
    store: kvSessionRecordStore(counting),
    me: `owner:${tag}`,
    other: `owner:${tag}-other`,
    putRaw: async (key, value, metadata) => {
      await env.DRILLS.put(key, value, metadata === undefined ? undefined : { metadata });
    },
    recordGets: () => gets,
  };
}

function memoryHarness(tag: string): Harness {
  const store = memorySessionRecordStore();
  let gets = 0;
  const findRecord = store.findRecord;
  return {
    store: {
      ...store,
      findRecord: async (keyId, sessionId) => {
        gets += 1;
        return findRecord(keyId, sessionId);
      },
    },
    me: `owner:${tag}`,
    other: `owner:${tag}-other`,
    putRaw: async (key, value, metadata) => store.putRaw(key, value, metadata),
    recordGets: () => gets,
  };
}

// 두 어댑터가 같은 계약을 지키는지 같은 케이스로 본다. 유스케이스 테스트는 in-memory 로
// 돌므로, 둘이 어긋나면 그 테스트의 통과가 KV 에서의 동작을 말해 주지 못한다
describe.each<[string, (tag: string) => Harness]>([
  ["KvSessionRecordStore", kvHarness],
  ["MemorySessionRecordStore", memoryHarness],
])("%s", (name, make) => {
  const tag = (t: string) => `${name}-${t}`;

  it("기록을 저장하고 주체와 세션 id 로 찾는다", async () => {
    const { store, me, other } = make(tag("find"));
    await store.saveRecord(record(me, "s1"));
    expect(await store.findRecord(me, "s1")).toEqual({ kind: "value", value: record(me, "s1") });
    expect(await store.findRecord(other, "s1")).toEqual({ kind: "missing" });
    expect(await store.findRecord(me, "s2")).toEqual({ kind: "missing" });
  });

  it("목록은 그 주체의 요약만 돌려주고, 요약에 주체의 주소가 없다", async () => {
    const { store, me, other } = make(tag("list"));
    await store.saveRecord(record(me, "s1"));
    await store.saveRecord(record(me, "s2", { turnCount: 7, hasReport: false, topic: "infra" }));
    await store.saveRecord(record(other, "s3"));
    const list = (await listOf(store, me)).sort((a, b) => a.sessionId.localeCompare(b.sessionId));
    expect(list).toEqual([
      {
        sessionId: "s1",
        questionId: "java-gc-pause",
        question: "GC 로그에서 Full GC가 반복됩니다",
        topic: "java",
        startedAt: "2026-12-02T01:00:00.000Z",
        endedAt: "2026-12-02T01:20:00.000Z",
        turnCount: 3,
        hasTranscript: true,
        hasReport: true,
        deletedAt: null,
      },
      expect.objectContaining({ sessionId: "s2", turnCount: 7, hasReport: false, topic: "infra" }),
    ]);
    expect(JSON.stringify(list)).not.toContain(me);
  });

  it("기록을 다시 쓰면 목록의 요약도 함께 바뀐다", async () => {
    const { store, me } = make(tag("resave"));
    await store.saveRecord(record(me, "s1"));
    await store.saveRecord(
      record(me, "s1", { hasTranscript: false, hasReport: false, deletedAt: "2026-12-03T00:00:00.000Z" }),
    );
    expect(await listOf(store, me)).toEqual([
      expect.objectContaining({
        sessionId: "s1",
        hasTranscript: false,
        hasReport: false,
        deletedAt: "2026-12-03T00:00:00.000Z",
      }),
    ]);
  });

  it("목록의 질문 문장은 잘려 있고 기록에는 온전히 남는다", async () => {
    const { store, me } = make(tag("long"));
    const long = "가".repeat(500);
    await store.saveRecord(record(me, "s1", { question: long }));
    const [summary] = await listOf(store, me);
    expect([...(summary.question ?? "")]).toHaveLength(LIST_QUESTION_CHARS);
    expect(summary.question?.endsWith("…")).toBe(true);
    expect(await store.findRecord(me, "s1")).toMatchObject({ kind: "value", value: { question: long } });
  });

  it("요약이 없는 기록은 그 키만 기록을 읽어 목록에 넣는다", async () => {
    const h = make(tag("nometa"));
    await h.store.saveRecord(record(h.me, "s1"));
    await h.putRaw(`session:${h.me}:s2`, JSON.stringify(record(h.me, "s2", { turnCount: 9, question: "나".repeat(200) })));
    const before = h.recordGets();
    const list = (await listOf(h.store, h.me)).sort((a, b) => a.sessionId.localeCompare(b.sessionId));
    expect(list.map((s) => [s.sessionId, s.turnCount])).toEqual([["s1", 3], ["s2", 9]]);
    // 기록에서 만든 요약도 같은 길이로 자른다
    expect([...(list[1].question ?? "")]).toHaveLength(LIST_QUESTION_CHARS);
    if (name === "KvSessionRecordStore") expect(h.recordGets() - before).toBe(1);
  });

  it.each([
    ["판이 다른 요약", { v: 2, turnCount: 99 }],
    ["필드가 빠진 요약", { v: 1, topic: "java" }],
    ["타입이 틀린 요약", { v: 1, rv: 1, questionId: null, question: null, topic: "java", startedAt: 1, endedAt: "x", turnCount: "3", hasTranscript: true, hasReport: true, deletedAt: null }],
    ["본문의 판이 빠진 요약", { v: 1, questionId: null, question: null, topic: "java", startedAt: "2026-12-02T01:00:00.000Z", endedAt: "2026-12-02T01:20:00.000Z", turnCount: 3, hasTranscript: true, hasReport: true, deletedAt: null }],
    ["턴 수가 정수가 아닌 요약", { v: 1, rv: 1, questionId: null, question: null, topic: "java", startedAt: "2026-12-02T01:00:00.000Z", endedAt: "2026-12-02T01:20:00.000Z", turnCount: 1.5, hasTranscript: true, hasReport: true, deletedAt: null }],
    ["객체가 아닌 요약", "깨짐"],
  ])("%s 은 버리고 기록을 읽어 목록에 넣는다", async (_case, metadata) => {
    const { store, me, putRaw } = make(tag(`badmeta-${_case}`));
    await putRaw(`session:${me}:s1`, JSON.stringify(record(me, "s1", { turnCount: 4 })), metadata);
    expect(await listOf(store, me)).toEqual([expect.objectContaining({ sessionId: "s1", turnCount: 4 })]);
  });

  it.each([
    ["읽을 줄 모르는 판의 기록", (me: string) => JSON.stringify({ ...record(me, "s1"), schemaVersion: 2 })],
    ["JSON 이 아닌 값", () => "{깨진 값"],
    ["본문의 주체가 키와 다른 기록", (_me: string, other: string) => JSON.stringify(record(other, "s1"))],
    ["본문의 세션 id 가 키와 다른 기록", (me: string) => JSON.stringify(record(me, "s-else"))],
  ])("요약이 없고 %s 은 목록에서 뺀다", async (_case, raw) => {
    const { store, me, other, putRaw } = make(tag(`skip-${_case}`));
    await store.saveRecord(record(me, "s0"));
    await putRaw(`session:${me}:s1`, raw(me, other));
    expect((await listOf(store, me)).map((s) => s.sessionId)).toEqual(["s0"]);
  });

  it("요약이 본문의 판을 모르는 판이라고 말하면 본문을 읽지 않고 목록에서 뺀다", async () => {
    const h = make(tag("rv"));
    await h.store.saveRecord(record(h.me, "s0"));
    const future = { ...listMetaOf(record(h.me, "s1")), rv: 2 };
    await h.putRaw(`session:${h.me}:s1`, JSON.stringify({ ...record(h.me, "s1"), schemaVersion: 2 }), future);
    // 본문의 판을 모양보다 먼저 본다. 모르는 판의 요약은 모양이 달라도 본문을 읽지 않는다
    await h.putRaw(`session:${h.me}:s2`, JSON.stringify({ schemaVersion: 2, shape: "new" }), { v: 1, rv: 2, shape: "new" });
    const before = h.recordGets();
    expect((await listOf(h.store, h.me)).map((s) => s.sessionId)).toEqual(["s0"]);
    if (name === "KvSessionRecordStore") expect(h.recordGets()).toBe(before);
  });

  it("주체 이름이 접두사로 겹치는 남의 기록은 목록에 섞이지 않는다", async () => {
    const { store, putRaw } = make(tag("colon"));
    const a = `owner:${tag("colon")}-a`;
    const ab = `${a}:b`;
    await store.saveRecord(record(a, "s1"));
    // "owner:…-a:b" 의 기록은 "owner:…-a" 의 접두사에 걸린다. 요약이 있는 것과 없는 것 둘 다 본다
    await store.saveRecord(record(ab, "s2"));
    await putRaw(`session:${ab}:s3`, JSON.stringify(record(ab, "s3")));
    expect((await listOf(store, a)).map((s) => s.sessionId)).toEqual(["s1"]);
    expect((await listOf(store, ab)).map((s) => s.sessionId).sort()).toEqual(["s2", "s3"]);
  });

  it("값이 없음, JSON 으로 풀리는 값, JSON 이 아닌 값을 가르고 어느 것도 던지지 않는다", async () => {
    const { store, me, putRaw } = make(tag("stored"));
    const of = (sessionId: string) => ({ keyId: me, sessionId });
    await putRaw(`session:${me}:bad`, "{깨진 값");
    await putRaw(`transcript:${me}:bad`, "{깨진 값");
    await putRaw(`report:${me}:bad`, "");
    // JSON 으로는 풀리지만 기록의 모양이 아닌 값. 손상이 아니라 값이다. 모양은 호출부가 본다
    await putRaw(`session:${me}:odd`, JSON.stringify({ schemaVersion: 2, shape: "new" }));
    await putRaw(`transcript:${me}:odd`, "null");

    expect(await store.findRecord(me, "bad")).toEqual({ kind: "corrupt" });
    expect(await store.readTranscript(of("bad"))).toEqual({ kind: "corrupt" });
    expect(await store.readReport(of("bad"))).toEqual({ kind: "corrupt" });
    expect(await store.findRecord(me, "odd")).toEqual({ kind: "value", value: { schemaVersion: 2, shape: "new" } });
    expect(await store.readTranscript(of("odd"))).toEqual({ kind: "value", value: null });
    expect(await store.findRecord(me, "none")).toEqual({ kind: "missing" });
    expect(await store.readTranscript(of("none"))).toEqual({ kind: "missing" });
    expect(await store.readReport(of("none"))).toEqual({ kind: "missing" });
  });

  it("목록에서 뺀 기록을 세션 id 와 이유로 알려 준다", async () => {
    const { store, me, other, putRaw } = make(tag("skipped"));
    await store.saveRecord(record(me, "ok"));
    await putRaw(`session:${me}:broken`, "{깨진 값");
    await putRaw(`session:${me}:future`, JSON.stringify({ ...record(me, "future"), schemaVersion: 2 }));
    await putRaw(`session:${me}:foreign`, JSON.stringify(record(other, "foreign")));
    await putRaw(`session:${me}:shape`, JSON.stringify({ ...record(me, "shape"), turnCount: "3" }));
    // 요약이 본문의 판을 모르는 판이라고 말하는 경우
    await putRaw(
      `session:${me}:rv`,
      JSON.stringify({ ...record(me, "rv"), schemaVersion: 2 }),
      { ...listMetaOf(record(me, "rv")), rv: 2 },
    );
    const { summaries, skipped } = await store.listSummaries(me);
    expect(summaries.map((s) => s.sessionId)).toEqual(["ok"]);
    expect([...skipped].sort((a, b) => a.sessionId.localeCompare(b.sessionId))).toEqual([
      { sessionId: "broken", reason: "unreadable" },
      { sessionId: "foreign", reason: "foreign" },
      { sessionId: "future", reason: "version" },
      { sessionId: "rv", reason: "version" },
      { sessionId: "shape", reason: "unreadable" },
    ]);
  });

  it.each(KNOWN_TOPIC_VALUES)("아는 주제(%s)는 목록용 요약에서 잘리지 않고 그대로 읽힌다", (topic) => {
    // 주제 열거값에 LIST_TOPIC_CHARS 를 넘는 값을 더하면 요약에서 잘려 목록과 통계에서 "기타"가 된다.
    // 그때는 상한을 올리고 metadata 의 바이트 한도 계산(KvSessionRecordStore 의 주석)을 다시 본다
    expect([...topic].length).toBeLessThanOrEqual(LIST_TOPIC_CHARS);
    const meta = listMetaOf(record("owner:x", "s1", { topic }));
    expect(meta.topic).toBe(topic);
    expect(readMeta(meta, "s1")).toMatchObject({ kind: "summary", summary: { topic } });
  });

  it("이 코드가 모르는 주제의 기록도 목록에 나오고 기타로 보인다. 저장된 값은 요약에도 그대로다", async () => {
    const { store, me, putRaw } = make(tag("topic"));
    // 요약이 있는 길: 새 코드가 쓴 기록과 요약
    const fresh = { ...record(me, "s1"), topic: "cooking" };
    await putRaw(`session:${me}:s1`, JSON.stringify(fresh), { ...listMetaOf(record(me, "s1")), topic: "cooking" });
    // 요약이 없는 길
    await putRaw(`session:${me}:s2`, JSON.stringify({ ...record(me, "s2"), topic: "baking" }));
    const { summaries, skipped } = await store.listSummaries(me);
    expect(summaries.map((s) => [s.sessionId, s.topic]).sort()).toEqual([["s1", "unknown"], ["s2", "unknown"]]);
    expect(skipped).toEqual([]);
    // 이 코드가 그 기록을 다시 써도(지우기) 저장된 주제는 바뀌지 않는다
    await store.saveRecord({ ...(fresh as SessionRecord), deletedAt: "2026-12-03T00:00:00.000Z" });
    expect(await store.findRecord(me, "s1")).toMatchObject({ kind: "value", value: { topic: "cooking" } });
    expect(listMetaOf(fresh as SessionRecord).topic).toBe("cooking");
  });

  it("요약의 시각이 toISOString 꼴이 아니면 요약을 버리고 기록을 읽는다", async () => {
    const { store, me, putRaw } = make(tag("isotime"));
    await putRaw(`session:${me}:s1`, JSON.stringify(record(me, "s1", { turnCount: 4 })), {
      ...listMetaOf(record(me, "s1")),
      startedAt: "2026-12-02T10:00:00.000+09:00",
      turnCount: 99,
    });
    expect(await listOf(store, me)).toEqual([expect.objectContaining({ sessionId: "s1", turnCount: 4 })]);
  });

  it("원문과 리포트를 저장하고 주체와 세션 id 로 읽는다", async () => {
    const { store, me, other } = make(tag("archive"));
    const of = { keyId: me, sessionId: "s1" };
    const messages = [{ role: "assistant" as const, content: "질문" }];
    await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages });
    await store.saveReport(me, report("s1"));
    expect(await store.readTranscript(of)).toEqual({
      kind: "value",
      value: { schemaVersion: 1, sessionId: "s1", messages },
    });
    expect(await store.readReport(of)).toEqual({ kind: "value", value: report("s1") });
    // 다른 주체, 다른 세션으로는 읽히지 않는다
    expect(await store.readTranscript({ keyId: other, sessionId: "s1" })).toEqual({ kind: "missing" });
    expect(await store.readReport({ keyId: me, sessionId: "s2" })).toEqual({ kind: "missing" });
  });

  it("지우기는 그 주체의 그 세션의 그 종류 하나만 지우고, 없는 것에도 성공한다", async () => {
    const { store, me, other } = make(tag("remove"));
    const s1 = { keyId: me, sessionId: "s1" };
    const s2 = { keyId: me, sessionId: "s2" };
    const theirs = { keyId: other, sessionId: "s1" };
    for (const of of [s1, s2, theirs]) {
      await store.saveRecord(record(of.keyId, of.sessionId));
      await store.saveTranscript(of.keyId, { schemaVersion: 1, sessionId: of.sessionId, messages: [] });
      await store.saveReport(of.keyId, report(of.sessionId));
    }

    await store.removeTranscript(s1);
    await store.removeTranscript(s1);

    expect(await store.readTranscript(s1)).toEqual({ kind: "missing" });
    expect((await store.readReport(s1)).kind).toBe("value");
    expect((await store.readTranscript(s2)).kind).toBe("value");
    expect((await store.readTranscript(theirs)).kind).toBe("value");
    // 세션 기록은 이 길로 지워지지 않는다
    expect((await store.findRecord(me, "s1")).kind).toBe("value");

    await store.removeReport(s1);
    expect(await store.readReport(s1)).toEqual({ kind: "missing" });
    expect((await store.readReport(s2)).kind).toBe("value");
    expect((await store.readReport(theirs)).kind).toBe("value");
  });

  it("기록 키를 지운다. 이미 없어도 조용히 성공하고 남의 기록과 다른 세션은 그대로다", async () => {
    const { store, me, other, putRaw } = make(tag("remove-record"));
    await putRaw(`session:${me}:s1`, "{깨진 값");
    await store.saveRecord(record(me, "s2"));
    await store.saveRecord(record(other, "s1"));
    await store.removeRecord(me, "s1");
    await store.removeRecord(me, "s1");
    expect(await store.findRecord(me, "s1")).toEqual({ kind: "missing" });
    expect((await store.findRecord(me, "s2")).kind).toBe("value");
    expect((await store.findRecord(other, "s1")).kind).toBe("value");
    expect((await store.listSummaries(me)).summaries.map((x) => x.sessionId)).toEqual(["s2"]);
  });

  it.each([
    ["null", "null"],
    ["숫자", "42"],
    ["배열", "[]"],
  ])("요약이 없고 객체가 아닌 값(%s)인 기록은 unreadable 로 빠진다", async (_case, raw) => {
    const { store, me, putRaw } = make(tag(`nonobject-${_case}`));
    await putRaw(`session:${me}:s1`, raw);
    expect((await store.listSummaries(me)).skipped).toEqual([{ sessionId: "s1", reason: "unreadable" }]);
  });

  it("본문의 주인이 자리와 다른 기록은 foreign 으로 빠진다(지우기로 치울 대상이 아니다)", async () => {
    const { store, me, other, putRaw } = make(tag("foreign"));
    await putRaw(`session:${me}:s1`, JSON.stringify(record(other, "s1")));
    expect((await store.listSummaries(me)).skipped).toEqual([{ sessionId: "s1", reason: "foreign" }]);
  });
});

describe("목록용 요약(metadata)", () => {
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

  it("가장 긴 경우에도 KV metadata 한도(1024바이트) 안이다", () => {
    const worst = record(`owner:${"a".repeat(64)}@${"b".repeat(180)}.example`, crypto.randomUUID(), {
      // JSON 에서 6바이트로 이스케이프되는 글자, 4바이트 글자, 한글을 각각 한도까지 채워 본다
      questionId: "q".repeat(120),
      startedAt: "2026-12-02T01:00:00.000Z",
      endedAt: "2026-12-02T01:20:00.000Z",
      turnCount: Number.MAX_SAFE_INTEGER,
      deletedAt: "2026-12-03T00:00:00.000Z",
    });
    for (const fill of ["\u0001", "😀", "한", '"', "\\"]) {
      const meta = listMetaOf({ ...worst, question: fill.repeat(5000) });
      expect(bytes(meta), JSON.stringify(fill)).toBeLessThanOrEqual(KV_METADATA_LIMIT_BYTES);
    }
  });

  it("KV 가 실제로 받아 주고 그대로 돌려준다", async () => {
    const me = "owner:meta-roundtrip";
    const store = kvSessionRecordStore(env.DRILLS);
    await store.saveRecord(record(me, "s1", { question: "\u0001".repeat(5000), questionId: "q".repeat(120) }));
    const { keys } = await env.DRILLS.list({ prefix: `session:${me}:` });
    expect(readMeta(keys[0].metadata, "s1").kind).toBe("summary");
  });

  it("주제가 아무리 길어도 KV metadata 한도 안이다", () => {
    const worst = record("owner:x", crypto.randomUUID(), {
      questionId: "q".repeat(120),
      turnCount: Number.MAX_SAFE_INTEGER,
      deletedAt: "2026-12-03T00:00:00.000Z",
    });
    for (const fill of ["\u0001", "😀", "한", "a"]) {
      const meta = listMetaOf({ ...worst, question: fill.repeat(5000), topic: fill.repeat(5000) });
      expect(bytes(meta), JSON.stringify(fill)).toBeLessThanOrEqual(KV_METADATA_LIMIT_BYTES);
    }
  });

  it("긴 주제의 기록도 KV 가 받아 주고, 목록에서는 기타이며 본문에는 온전히 남는다", async () => {
    const me = "owner:meta-long-topic";
    const store = kvSessionRecordStore(env.DRILLS);
    const topic = "주".repeat(2000);
    await store.saveRecord(record(me, "s1", { topic }));
    const { summaries } = await store.listSummaries(me);
    expect(summaries).toEqual([expect.objectContaining({ sessionId: "s1", topic: "unknown" })]);
    expect(await store.findRecord(me, "s1")).toMatchObject({ kind: "value", value: { topic } });
  });

  it("아는 주제는 목록용 요약에서 자르지 않는다", () => {
    for (const topic of ["spring", "kotlin", "java", "infra", "design", "unknown"]) {
      expect(listMetaOf(record("owner:x", "s1", { topic })).topic).toBe(topic);
    }
  });

  it("요약에는 주체의 주소가 없고 본문의 판이 들어 있다", () => {
    const meta = listMetaOf(record("owner:secret@example.com", "s1"));
    expect(JSON.stringify(meta)).not.toContain("secret@example.com");
    expect(meta).toMatchObject({ v: 1, rv: 1 });
  });

  it("지금 질문 목록의 문장은 목록에서 잘리지 않는다", () => {
    for (const q of INTERVIEW_QUESTIONS) expect(truncateQuestion(q.text), q.id).toBe(q.text);
  });

  it("짧은 질문은 자르지 않고, 긴 질문은 글자 단위로 자른다", () => {
    expect(truncateQuestion("짧은 질문")).toBe("짧은 질문");
    expect(truncateQuestion("가".repeat(LIST_QUESTION_CHARS))).toBe("가".repeat(LIST_QUESTION_CHARS));
    const cut = truncateQuestion("😀".repeat(LIST_QUESTION_CHARS + 1));
    expect([...cut]).toHaveLength(LIST_QUESTION_CHARS);
    // 4바이트 글자가 반으로 갈리지 않는다
    expect(cut).toBe(`${"😀".repeat(LIST_QUESTION_CHARS - 1)}…`);
  });

  it("세션 id 는 요약이 아니라 키에서 온다", () => {
    const meta = { ...listMetaOf(record("owner:x", "s1")), sessionId: "forged" };
    const reading = readMeta(meta, "from-key");
    expect(reading.kind === "summary" && reading.summary.sessionId).toBe("from-key");
    const fromRecord = readRecordForList(record("owner:x", "s1"), { keyId: "owner:x", sessionId: "s1" });
    expect(fromRecord.kind === "summary" && fromRecord.summary.sessionId).toBe("s1");
  });
});

describe("KvSessionRecordStore 는 저장소의 실패를 손상으로 바꾸지 않는다", () => {
  it("KV 의 get 이 던지면 읽기도 던진다. corrupt 나 missing 으로 답하지 않는다", async () => {
    const failing = new Proxy(env.DRILLS, {
      get(target, prop) {
        if (prop === "get") {
          return async () => {
            throw new Error("KV 일시 오류");
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as KVNamespace;
    const store = kvSessionRecordStore(failing);
    const of = { keyId: "owner:kv-fail", sessionId: "s1" };
    await expect(store.findRecord(of.keyId, of.sessionId)).rejects.toThrow("KV 일시 오류");
    await expect(store.readTranscript(of)).rejects.toThrow("KV 일시 오류");
    await expect(store.readReport(of)).rejects.toThrow("KV 일시 오류");
  });
});

describe("KvSessionRecordStore 의 목록이 기록을 읽는 횟수", () => {
  it("요약이 있는 기록은 하나도 읽지 않는다", async () => {
    const h = kvHarness("kv-noget");
    for (const id of ["s1", "s2", "s3"]) await h.store.saveRecord(record(h.me, id));
    const before = h.recordGets();
    expect(await listOf(h.store, h.me)).toHaveLength(3);
    expect(h.recordGets()).toBe(before);
  });

  it("요약이 없는 기록이 많아도 한 번에 FALLBACK_BATCH 개까지만 읽는다", async () => {
    const me = "owner:kv-batch";
    const total = FALLBACK_BATCH * 2 + 3;
    for (let i = 0; i < total; i++) {
      await env.DRILLS.put(`session:${me}:s${i}`, JSON.stringify(record(me, `s${i}`)));
    }
    let inFlight = 0;
    let peak = 0;
    const slow = new Proxy(env.DRILLS, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (prop === "get") {
          return async (...args: unknown[]) => {
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            try {
              return await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
            } finally {
              inFlight -= 1;
            }
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    }) as KVNamespace;
    expect(await listOf(kvSessionRecordStore(slow), me)).toHaveLength(total);
    expect(peak).toBeLessThanOrEqual(FALLBACK_BATCH);
    expect(peak).toBeGreaterThan(1);
  });
});

describe("KvSessionRecordStore 와 같은 네임스페이스의 다른 기록", () => {
  it("만료를 걸지 않는다", async () => {
    const me = "owner:ttl";
    const store = kvSessionRecordStore(env.DRILLS);
    await store.saveRecord(record(me, "s1"));
    await store.saveTranscript(me, { schemaVersion: 1, sessionId: "s1", messages: [] });
    await store.saveReport(me, report("s1"));
    const { keys } = await env.DRILLS.list({ prefix: "" });
    for (const name of [`session:${me}:s1`, `transcript:${me}:s1`, `report:${me}:s1`]) {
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
    expect(await listOf(store, me)).toHaveLength(1);
    expect((await drills.listAllStuck(me)).map((s) => s.date)).toEqual(["2026-09-23"]);
  });

  it("주체 이름이 접두사로 겹쳐도 남의 요약이 목록에 섞이지 않는다", async () => {
    const store = kvSessionRecordStore(env.DRILLS);
    await store.saveRecord(record("owner:pre", "s1"));
    await store.saveRecord(record("owner:prefix", "s2"));
    expect((await listOf(store, "owner:pre")).map((s) => s.sessionId)).toEqual(["s1"]);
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
