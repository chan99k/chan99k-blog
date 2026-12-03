import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { CandidateStore } from "../src/application/ports";
import { candidateSetOf, type Candidate, type CandidateSet } from "../src/domain/interview/Candidate";
import {
  candidateKey,
  candidateMetaOf,
  kvCandidateStore,
  readCandidateMeta,
} from "../src/infrastructure/kv/KvCandidateStore";
import { memoryCandidateStore } from "../src/infrastructure/memory/MemoryCandidateStore";

const candidate = (id: string, status: Candidate["status"]): Candidate => ({
  id,
  text: "문단",
  evidence: { turn: 1, quote: "답의 구절" },
  status,
  approvedText: status === "approved" ? "문단" : null,
  decidedAt: status === "pending" ? null : "2026-12-03T02:00:00.000Z",
});

const set = (keyId: string, sessionId: string, candidates: Candidate[] = [candidate("c1", "pending")]): CandidateSet =>
  candidateSetOf({ keyId, sessionId, classifiedAt: "2026-12-03T01:00:00.000Z", truncated: false, candidates });

const ADAPTERS: [string, () => CandidateStore & { putRaw?: (k: string, v: string, m?: unknown) => void }][] = [
  ["kv", () => kvCandidateStore(env.DRILLS)],
  ["memory", () => memoryCandidateStore()],
];

describe.each(ADAPTERS)("CandidateStore (%s)", (name, make) => {
  const ME = `owner:cand-${name}@example.com`;

  it("쓴 문서를 주체와 세션 id 로 읽고, 키는 candidate:{keyId}:{sessionId} 다", async () => {
    const store = make();
    await store.save(set(ME, "s-1"));
    const found = await store.find({ keyId: ME, sessionId: "s-1" });
    expect(found.kind === "value" && found.value).toEqual(set(ME, "s-1"));
    expect(candidateKey({ keyId: ME, sessionId: "s-1" })).toBe(`candidate:${ME}:s-1`);
  });

  it("남의 주체로는 같은 세션 id 의 문서가 없다", async () => {
    const store = make();
    await store.save(set(ME, "s-2"));
    expect(await store.find({ keyId: `${ME}x`, sessionId: "s-2" })).toEqual({ kind: "missing" });
  });

  it("목록은 상태별 건수만 들고, 접두사가 겹치는 다른 주체의 문서는 넣지 않는다", async () => {
    const store = make();
    const who = `${ME}:list`;
    await store.save(set(who, "a1", [candidate("c1", "approved"), candidate("c2", "discarded"), candidate("c3", "pending")]));
    await store.save(set(`${who}:b`, "a2"));
    const listing = await store.list(who);
    expect(listing.summaries).toEqual([
      { sessionId: "a1", classifiedAt: "2026-12-03T01:00:00.000Z", counts: { total: 3, pending: 1, approved: 1, discarded: 1 } },
    ]);
    expect(listing.skipped).toEqual([]);
  });

  it("지우면 없고, 없는 것을 지워도 성공한다", async () => {
    const store = make();
    await store.save(set(ME, "s-3"));
    await store.remove({ keyId: ME, sessionId: "s-3" });
    await store.remove({ keyId: ME, sessionId: "s-3" });
    expect(await store.find({ keyId: ME, sessionId: "s-3" })).toEqual({ kind: "missing" });
  });

  it("분류 중 표시는 두 번째 claim 에서 false 이고, release 뒤에는 다시 잡힌다. 후보 목록에는 섞이지 않는다", async () => {
    const store = make();
    const of = { keyId: `${ME}:claim`, sessionId: "c-1" };
    expect(await store.claim(of)).toBe(true);
    expect(await store.claim(of)).toBe(false);
    expect(await store.claim({ ...of, sessionId: "c-2" })).toBe(true);
    expect((await store.list(of.keyId)).summaries).toEqual([]);
    await store.release(of);
    expect(await store.claim(of)).toBe(true);
  });

  it("JSON 이 아닌 값은 corrupt 로 돌려주고 던지지 않는다", async () => {
    const store = make();
    const key = candidateKey({ keyId: ME, sessionId: "s-4" });
    if (name === "kv") await env.DRILLS.put(key, "{깨짐");
    else store.putRaw?.(key, "{깨짐");
    expect(await store.find({ keyId: ME, sessionId: "s-4" })).toEqual({ kind: "corrupt" });
  });

  it("요약을 쓸 수 없으면 문서를 읽고, 읽지 못하면 이유와 함께 뺀다", async () => {
    const store = make();
    const who = `${ME}:fallback`;
    const good = set(who, "f1");
    const put = async (key: string, value: string) =>
      name === "kv" ? env.DRILLS.put(key, value) : store.putRaw?.(key, value);
    await put(candidateKey(good), JSON.stringify(good));
    await put(candidateKey({ keyId: who, sessionId: "f2" }), "{깨짐");
    await put(candidateKey({ keyId: who, sessionId: "f3" }), JSON.stringify({ ...set(who, "f3"), schemaVersion: 9 }));
    await put(candidateKey({ keyId: who, sessionId: "f4" }), JSON.stringify(set("owner:someone-else", "f4")));
    const listing = await store.list(who);
    expect(listing.summaries.map((s) => s.sessionId)).toEqual(["f1"]);
    expect([...listing.skipped].sort((a, b) => a.sessionId.localeCompare(b.sessionId))).toEqual([
      { sessionId: "f2", reason: "unreadable" },
      { sessionId: "f3", reason: "version" },
      { sessionId: "f4", reason: "unreadable" },
    ]);
  });
});

describe("candidate metadata", () => {
  it("문단과 근거 조각을 싣지 않는다", () => {
    const meta = JSON.stringify(candidateMetaOf(set("owner:x", "s")));
    expect(meta).not.toContain("문단");
    expect(meta).not.toContain("답의 구절");
  });

  it("모르는 문서 판이면 skip, 건수가 맞지 않으면 unusable 이다", () => {
    const meta = candidateMetaOf(set("owner:x", "s"));
    expect(readCandidateMeta({ ...meta, rv: 9 }, "s")).toEqual({ kind: "skip" });
    expect(readCandidateMeta({ ...meta, counts: { ...meta.counts, total: 9 } }, "s")).toEqual({ kind: "unusable" });
    expect(readCandidateMeta(null, "s")).toEqual({ kind: "unusable" });
  });
});
