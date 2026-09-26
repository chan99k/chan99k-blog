import { env } from "cloudflare:test";
import { describe, it, expect, vi } from "vitest";
import type { Drill } from "../src/domain/drill/Drill";
import type { StuckRecord } from "../src/domain/drill/StuckRecord";
import { kvDrillStore } from "../src/infrastructure/kv/KvDrillStore";
import { kvCorpusReader } from "../src/infrastructure/kv/KvCorpusReader";
import { slackNotifier } from "../src/infrastructure/slack/SlackNotifier";
import { cyclicDrillSelector } from "../src/infrastructure/drill/CyclicDrillSelector";

const drill = (over: Partial<Drill> = {}): Drill => ({
  schemaVersion: 1,
  id: "01900000-0000-7000-8000-000000000000",
  keyId: "owner:x",
  date: "2026-09-23",
  postSlug: "a",
  status: "pending",
  sessionId: null,
  openedAt: null,
  closedAt: null,
  ...over,
});

const stuck = (over: Partial<StuckRecord>): StuckRecord => ({
  schemaVersion: 1,
  id: "id",
  keyId: "owner:x",
  date: "2026-09-23",
  postSlug: "a",
  turn: 2,
  question: "q",
  answer: "a",
  selfReport: "stuck",
  modelVerdict: "insufficient",
  modelReason: "r",
  createdAt: "2026-09-23T00:00:00Z",
  ...over,
});

describe("KvDrillStore", () => {
  const store = () => kvDrillStore(env.DRILLS);

  it("드릴을 저장하고 다시 읽는다. 없는 날짜는 null", async () => {
    const d = drill({ status: "open", sessionId: "s1" });
    await store().saveDrill(d);
    expect(await store().findDrill("owner:x", "2026-09-23")).toEqual(d);
    expect(await store().findDrill("owner:x", "2026-09-24")).toBeNull();
  });

  it("막힘 기록은 턴을 두 자리로 채운 키에 만료 없이 쓴다", async () => {
    await store().saveStuck(stuck({ turn: 2 }));
    const { keys } = await env.DRILLS.list({ prefix: "stuck:" });
    expect(keys.map((k) => k.name)).toEqual(["stuck:owner:x:2026-09-23:02"]);
    expect(keys[0].expiration).toBeUndefined();
  });

  it("listStuck은 그 주체의 그 달 기록만 (date, turn) 순으로 돌려준다", async () => {
    await Promise.all([
      store().saveStuck(stuck({ date: "2026-09-23", turn: 10 })),
      store().saveStuck(stuck({ date: "2026-09-23", turn: 2 })),
      store().saveStuck(stuck({ date: "2026-09-01", turn: 3 })),
      store().saveStuck(stuck({ date: "2026-10-01", turn: 2 })),
      store().saveStuck(stuck({ keyId: "owner:y", date: "2026-09-05", turn: 2 })),
    ]);
    const got = await store().listStuck("owner:x", "2026-09");
    expect(got.map((r) => [r.date, r.turn])).toEqual([
      ["2026-09-01", 3],
      ["2026-09-23", 2],
      ["2026-09-23", 10],
    ]);
  });

  it("커서를 저장하고 읽는다. 없으면 null", async () => {
    expect(await store().findCursor("owner:x")).toBeNull();
    await store().saveCursor("owner:x", { lastSlug: "b" });
    expect(await store().findCursor("owner:x")).toEqual({ lastSlug: "b" });
  });
});

describe("KvCorpusReader 슬러그 조회", () => {
  it("publishedSlugs는 접두사를 떼고 정렬한다. post는 본문 또는 null", async () => {
    await env.CORPUS.put("posts:zeta", "Z 본문");
    await env.CORPUS.put("posts:alpha", "A 본문");
    await env.CORPUS.put("persona:default", "p");
    const corpus = kvCorpusReader(env.CORPUS);
    expect(await corpus.publishedSlugs()).toEqual(["alpha", "zeta"]);
    expect(await corpus.post("alpha")).toBe("A 본문");
    expect(await corpus.post("missing")).toBeNull();
  });
});

describe("CyclicDrillSelector", () => {
  it("nextSlug와 같은 답을 준다. 빈 목록은 null", async () => {
    const sel = cyclicDrillSelector();
    expect(await sel.pick(["a", "b"], { lastSlug: "a" })).toBe("b");
    expect(await sel.pick(["a", "b"], { lastSlug: "b" })).toBe("a");
    expect(await sel.pick([], { lastSlug: null })).toBeNull();
  });
});

describe("SlackNotifier", () => {
  const URL = "https://hooks.slack.com/services/SECRET/PATH";

  it("text를 JSON으로 한 번 POST한다", async () => {
    const f = vi.fn(async () => new Response("ok", { status: 200 }));
    await slackNotifier(URL, f).notify({ text: "오늘의 질문: 제목" });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ text: "오늘의 질문: 제목" });
  });

  it("2xx가 아니면 던지고, 메시지에 webhook URL이 없다", async () => {
    const f = vi.fn(async () => new Response("no", { status: 500 }));
    const err = await slackNotifier(URL, f)
      .notify({ text: "t" })
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("500");
    expect((err as Error).message).not.toContain("SECRET");
  });
});
