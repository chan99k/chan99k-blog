import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChatModelEvent } from "../src/application/ports";
import { claudeChatModel, eventsOf, parseChatStream, toRequestBody } from "../src/infrastructure/claude/ClaudeChatModel";
import { ERASE_DELAY_MS, durableChatGate, durableChatLedger, durableChatSpend, durableInviteState } from "../src/infrastructure/chat/ChatDurableObjects";
import { GATE_LEASE_MS } from "../src/domain/chat/ChatGate";
import { kvPublicCorpus } from "../src/infrastructure/kv/KvPublicCorpus";
import { kvBudgetLedger } from "../src/infrastructure/kv/KvBudgetLedger";
import { BUNDLE, RETRY_DOC } from "./fixtures/chat";


describe("ChatBudget(Durable Object): 채팅 몫 장부", () => {
  // 테스트마다 다른 달을 써서 전역 장부의 상태가 섞이지 않게 한다
  let n = 0;
  const nextNow = () => {
    const i = n++;
    return new Date(Date.UTC(2030 + Math.floor(i / 12), i % 12, 3));
  };

  it("상한 안에서만 잡는다 (경계값)", async () => {
    const ledger = durableChatLedger(env.CHAT_BUDGET!);
    const now = nextNow();
    expect(await ledger.tryReserve(250, now, 500)).not.toBeNull();
    expect(await ledger.tryReserve(250, now, 500)).not.toBeNull();
    expect(await ledger.tryReserve(0.01, now, 500)).toBeNull();
  });

  it("정산은 잡아 둔 금액을 실제 금액으로 바꾸고, 이 턴을 뺀 전후 금액을 돌려준다", async () => {
    const ledger = durableChatLedger(env.CHAT_BUDGET!);
    const now = nextNow();
    const other = await ledger.tryReserve(250, now, 10000);
    const mine = (await ledger.tryReserve(250, now, 10000))!;
    expect(await ledger.settle(mine, 3.78)).toEqual({ beforeKrw: 250, afterKrw: 253.78 });
    await ledger.release(other!);
    // 이제 남은 것은 정산한 3.78원뿐이라 상한 3.78 에서 더 잡지 못한다
    expect(await ledger.tryReserve(0.01, now, 3.78)).toBeNull();
    expect(await ledger.tryReserve(0, now, 3.78)).not.toBeNull();
  });

  it("환불하면 잡아 둔 금액이 사라진다. 두 번 환불해도 조용하다", async () => {
    const ledger = durableChatLedger(env.CHAT_BUDGET!);
    const now = nextNow();
    const r = (await ledger.tryReserve(250, now, 250))!;
    await ledger.release(r);
    await ledger.release(r);
    expect(await ledger.tryReserve(250, now, 250)).not.toBeNull();
  });

  it("동시에 잡아도 상한을 넘지 않는다(10개 중 4개만)", async () => {
    const ledger = durableChatLedger(env.CHAT_BUDGET!);
    const now = nextNow();
    const results = await Promise.all(Array.from({ length: 10 }, () => ledger.tryReserve(250, now, 1000)));
    expect(results.filter((r) => r !== null)).toHaveLength(4);
  });

  it("선점 수명(10분)이 지난 뒤 정산해도 실제 금액은 쌓이고, 지난 선점은 지출에서 빠져 있다", async () => {
    const stub = env.CHAT_BUDGET!.get(env.CHAT_BUDGET!.idFromName("chat-budget"));
    const month = "2040-01";
    const t = Date.UTC(2040, 0, 3);
    const a = (await stub.tryReserve(month, 250, 10000, t))!;
    await stub.tryReserve(month, 250, 10000, t);
    // 11분 뒤: 두 선점 모두 수명이 지났다
    expect(await stub.spent(month, t + 11 * 60_000)).toBe(0);
    expect(await stub.settle(month, a, 3.5, t + 11 * 60_000)).toEqual({ beforeKrw: 0, afterKrw: 3.5 });
    expect(await stub.spent(month, t + 11 * 60_000)).toBe(3.5);
  });

  it("달은 한국 시간으로 나눈다. 말일 15:00 UTC 부터는 다음 달 장부에 잡는다 (C9K-471, 경계값)", async () => {
    const ledger = durableChatLedger(env.CHAT_BUDGET!);
    const lastKst = new Date("2041-05-31T14:59:59.000Z");
    const firstKst = new Date("2041-05-31T15:00:00.000Z");
    const a = (await ledger.tryReserve(250, lastKst, 250))!;
    const b = (await ledger.tryReserve(250, firstKst, 250))!;
    expect(a.startsWith("2041-05:")).toBe(true);
    expect(b.startsWith("2041-06:")).toBe(true);
    // 각 달의 상한(250)을 한 번씩만 썼으므로 두 달 모두 더 잡지 못한다
    expect(await ledger.tryReserve(0.01, lastKst, 250)).toBeNull();
    expect(await ledger.tryReserve(0.01, firstKst, 250)).toBeNull();
    const spend = durableChatSpend(env.CHAT_BUDGET!);
    expect(await spend.spent(firstKst)).toBe(250);
  });

  it("면접 장부(KV)와 섞이지 않는다", async () => {
    const now = nextNow();
    await durableChatLedger(env.CHAT_BUDGET!).tryReserve(250, now, 10000);
    expect(await kvBudgetLedger(env.COUNTERS).spent(now)).toBe(0);
  });
});

describe("InviteState(Durable Object): 초대 링크의 줄", () => {
  const gate = () => durableChatGate(env.INVITE_STATE!);
  const T = new Date("2030-01-01T00:00:00Z");
  const at = (ms: number) => new Date(T.getTime() + ms);

  it("동시에 10개를 세우면 1개만 받는다", async () => {
    const key = `invite:gate-${crypto.randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 10 }, () => gate().acquire(key, T)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "busy")).toHaveLength(9);
  });

  it("풀면 5초 뒤에 다시 받고, 센 턴 수를 준다", async () => {
    const key = `invite:gate-${crypto.randomUUID()}`;
    const first = await gate().acquire(key, T);
    if (!first.ok) throw new Error("첫 줄을 받지 못했다");
    expect(first.used).toBe(0);
    expect(await durableInviteState(env.INVITE_STATE!).countTurn(key, first.lease, 15)).toEqual({ ok: true, used: 1 });
    await gate().release(key, first.lease);
    expect(await gate().acquire(key, at(4999))).toEqual({ ok: false, reason: "too_soon" });
    const second = await gate().acquire(key, at(5000));
    expect(second).toMatchObject({ ok: true, used: 1 });
  });

  it("풀지 않은 잠금은 수명이 지나면 풀린다", async () => {
    const key = `invite:gate-${crypto.randomUUID()}`;
    await gate().acquire(key, T);
    expect(await gate().acquire(key, at(GATE_LEASE_MS - 1))).toEqual({ ok: false, reason: "busy" });
    expect(await gate().acquire(key, at(GATE_LEASE_MS))).toMatchObject({ ok: true });
  });

  it("받아들일 때마다 마지막 질문 + 90일로 지우기 알람을 미루고, 알람이 울리면 상태를 지운다 (PR #44 재리뷰 N5)", async () => {
    const key = `invite:gate-${crypto.randomUUID()}`;
    const first = await gate().acquire(key, T);
    if (!first.ok) throw new Error("x");
    await gate().release(key, first.lease);
    await gate().acquire(key, at(10_000));
    const stub = env.INVITE_STATE!.get(env.INVITE_STATE!.idFromName(key));
    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.getAlarm()).toBe(T.getTime() + 10_000 + 90 * 86_400_000);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.get("gate")).toBeUndefined();
    });
  });

  it("초대 링크가 다르면 줄도 다르다", async () => {
    const a = await gate().acquire(`invite:gate-${crypto.randomUUID()}`, T);
    const b = await gate().acquire(`invite:gate-${crypto.randomUUID()}`, T);
    expect([a.ok, b.ok]).toEqual([true, true]);
  });
});

describe("KvPublicCorpus: public: 자료만 읽는다", () => {
  beforeEach(async () => {
    for (const k of ["public:bundle", "public:doc:post:retry", "posts:retry"]) await env.CORPUS.delete(k);
  });

  it("묶음과 문서를 읽는다", async () => {
    await env.CORPUS.put("public:bundle", JSON.stringify(BUNDLE));
    await env.CORPUS.put("public:doc:post:retry", JSON.stringify(RETRY_DOC));
    const corpus = kvPublicCorpus(env.CORPUS);
    expect((await corpus.bundle())?.faqs).toHaveLength(2);
    expect((await corpus.doc({ kind: "post", slug: "retry" }))?.paragraphs).toHaveLength(2);
  });

  it("면접의 posts: 키에 있는 글은 열지 않는다", async () => {
    await env.CORPUS.put("posts:retry", "면접관용 본문");
    expect(await kvPublicCorpus(env.CORPUS).doc({ kind: "post", slug: "retry" })).toBeNull();
  });

  it("판이 다르거나 JSON 이 아니면 없는 것으로 본다", async () => {
    await env.CORPUS.put("public:bundle", JSON.stringify({ ...BUNDLE, v: 99 }));
    expect(await kvPublicCorpus(env.CORPUS).bundle()).toBeNull();
    await env.CORPUS.put("public:bundle", "not json");
    expect(await kvPublicCorpus(env.CORPUS).bundle()).toBeNull();
  });

  it("키와 본문의 문서가 다르면 쓰지 않는다", async () => {
    await env.CORPUS.put("public:doc:post:retry", JSON.stringify({ ...RETRY_DOC, slug: "other" }));
    expect(await kvPublicCorpus(env.CORPUS).doc({ kind: "post", slug: "retry" })).toBeNull();
  });
});

describe("ClaudeChatModel: 요청과 스트림", () => {
  it("묶음에 캐시 표시를 달고 도구 선택을 싣는다", () => {
    const body = toRequestBody({
      system: [
        { text: "지시", cache: false },
        { text: "묶음", cache: true },
      ],
      messages: [{ role: "user", content: [{ type: "text", text: "q" }] }],
      tools: [{ name: "read_section", description: "d", inputSchema: { type: "object" } }],
      toolChoice: "none",
      maxTokens: 600,
    });
    expect(body.system).toEqual([
      { type: "text", text: "지시" },
      { type: "text", text: "묶음", cache_control: { type: "ephemeral" } },
    ]);
    expect(body.tool_choice).toEqual({ type: "none" });
    expect(body.max_tokens).toBe(600);
    expect(body.tools).toEqual([{ name: "read_section", description: "d", input_schema: { type: "object" } }]);
  });

  it("글자, 조각으로 온 도구 입력, 사용량을 읽는다", async () => {
    const frames = [
      { type: "message_start", message: { usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 2000, cache_creation_input_tokens: 5 } } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "찾아본다" } },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "read_section" } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"doc":"post:re' } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: 'try","section":"why"}' } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", usage: { output_tokens: 40 } },
      { type: "message_stop" },
    ];
    const text = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");
    const body = new Response(text).body!;
    const events: ChatModelEvent[] = [];
    for await (const e of parseChatStream(body)) events.push(e);
    expect(events).toEqual([
      { type: "usage", usage: { input: 100, output: 0, cacheRead: 2000, cacheWrite: 5 } },
      { type: "text", text: "찾아본다" },
      { type: "tool_use", id: "t1", name: "read_section", input: { doc: "post:retry", section: "why" } },
      { type: "usage", usage: { input: 0, output: 40, cacheRead: 0, cacheWrite: 0 } },
    ]);
  });

  const streamOf = (...frames: unknown[]) =>
    new Response(frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("")).body!;
  const drain = async (body: ReadableStream<Uint8Array>) => {
    const out: ChatModelEvent[] = [];
    for await (const e of parseChatStream(body)) out.push(e);
    return out;
  };

  it("error 사건 하나만으로 던진다(message_stop 검사와 따로)", () => {
    const open = new Map();
    expect(() => [...eventsOf({ type: "error", error: { type: "overloaded_error" } }, open, { stopped: true })]).toThrow(
      /overloaded_error/,
    );
  });

  it("상류 호출을 끊으면(끊김, 마감) 상류 실패(AppError)로 던진다", async () => {
    const controller = new AbortController();
    controller.abort();
    const model = claudeChatModel("k", undefined, async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(
      model.call({ system: [], messages: [], tools: [], toolChoice: "auto", maxTokens: 1, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "CLAUDE_API_ERROR", status: 504 });
  });

  it("스트림 도중의 상류 오류(overloaded)는 던진다", async () => {
    const body = streamOf(
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "반쯤" } },
      { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
    );
    await expect(drain(body)).rejects.toMatchObject({ code: "CLAUDE_API_ERROR", status: 502 });
  });

  it("끝 표시(message_stop) 없이 끝난 스트림은 던진다", async () => {
    const body = streamOf({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "잘린 답" } });
    await expect(drain(body)).rejects.toMatchObject({ code: "CLAUDE_API_ERROR" });
  });

  it("소비자가 멈추면 상류 본문을 취소한다", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "a" } })}\n\n`));
      },
      cancel() {
        cancelled = true;
      },
    });
    const it = parseChatStream(body)[Symbol.asyncIterator]();
    await it.next();
    await it.return?.();
    expect(cancelled).toBe(true);
  });

  it("깨진 도구 입력은 빈 객체가 된다", () => {
    const open = new Map([[0, { id: "t", name: "read_section", json: "{깨짐" }]]);
    expect([...eventsOf({ type: "content_block_stop", index: 0 }, open)]).toEqual([
      { type: "tool_use", id: "t", name: "read_section", input: {} },
    ]);
  });
});

describe("운영 화면의 키 판별(C9K-434): 접두사가 겹치는 다른 링크의 키를 고르지 않는다", () => {
  const id = "0b0c6f1e-6a3f-4c1b-9b7e-2f1d3c4b5a69";

  it("턴 기록은 <keyId>:<날짜>:<uuid> 꼴만 그 링크의 것이다", async () => {
    const { isTurnOf } = await import("../src/infrastructure/kv/KvChatRecordStore");
    expect(isTurnOf(`chat-turn:invite:a:2026-12-03:${id}`, "invite:a")).toBe(true);
    expect(isTurnOf(`chat-turn:invite:a:x:2026-12-03:${id}`, "invite:a")).toBe(false);
    expect(isTurnOf(`chat-turn:invite:ab:2026-12-03:${id}`, "invite:a")).toBe(false);
    expect(isTurnOf(`chat-turn:invite:a:2026-12-03:${id}:more`, "invite:a")).toBe(false);
  });

  it("초대 목록은 invite: 접두사의 reviewer 레코드만 주고 owner 레코드는 지우지 않는다", async () => {
    const { kvInviteDirectory } = await import("../src/infrastructure/kv/KvKeyStore");
    await env.KEYS.put("owner:dir@example.com", JSON.stringify({ role: "owner", key: "owner:dir@example.com", tier: "sonnet" }));
    await env.KEYS.put("invite:dir-broken", "{not json");
    await env.KEYS.put(
      "invite:dir-ok",
      JSON.stringify({ role: "reviewer", key: "invite:dir-ok", tier: "sonnet", company: "c", totalLimit: 15, expiresAt: "2999-01-01T00:00:00Z", issuedAt: "2026-12-01T00:00:00Z" }),
    );
    const dir = kvInviteDirectory(env.KEYS);
    expect((await dir.list()).map((r) => r.key)).toContain("invite:dir-ok");
    expect((await dir.list()).map((r) => r.key)).not.toContain("invite:dir-broken");
    await expect(dir.remove("owner:dir@example.com")).rejects.toThrow();
    expect(await env.KEYS.get("owner:dir@example.com")).not.toBeNull();
  });

  it("release 는 잠금을 쥐고 있었는지 돌려준다. reset 뒤의 release 는 false 이고 상태를 다시 만들지 않는다 (C9K-471)", async () => {
    const ns = env.INVITE_STATE!;
    const stub = ns.get(ns.idFromName("invite:release-after-reset"));
    const now = Date.UTC(2030, 5, 1);
    const a = await stub.acquire(now);
    if (!a.ok) throw new Error("줄에 서지 못했다");
    expect(await stub.release("someone-else")).toBe(false);
    expect(await stub.release(a.lease)).toBe(true);
    expect(await stub.release(a.lease)).toBe(false);
    const b = await stub.acquire(now + 10_000);
    if (!b.ok) throw new Error("줄에 서지 못했다");
    await stub.reset();
    expect(await stub.release(b.lease)).toBe(false);
    expect((await stub.snapshot()).used).toBe(0);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.get("gate")).toBeUndefined();
    });
  });

  it("줄의 reset 은 상태와 지우기 알람을 함께 지운다", async () => {
    const ns = env.INVITE_STATE!;
    const stub = ns.get(ns.idFromName("invite:reset-check"));
    const got = await stub.acquire(Date.now());
    if (!got.ok) throw new Error("줄에 서지 못했다");
    await stub.countTurn(got.lease, 15);
    await stub.release(got.lease);
    expect((await stub.snapshot()).used).toBe(1);
    await stub.reset();
    expect((await stub.snapshot()).used).toBe(0);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });
});

describe("InviteState(Durable Object): 초대 링크의 바뀌는 상태 (C9K-500)", () => {
  const ns = () => env.INVITE_STATE!;
  const store = () => durableInviteState(ns());
  const stubOf = (key: string) => ns().get(ns().idFromName(key));
  const fresh = () => `invite:state-${crypto.randomUUID()}`;
  const EXPIRES = "2030-02-01T00:00:00.000Z";
  const DAY = 86_400_000;
  const t = (iso: string) => new Date(iso);

  it("필드마다 따로 써서 방문, 동의, 회수, 쓴 턴 수가 서로를 지우지 않는다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const got = await stub.acquire(Date.UTC(2030, 0, 2));
    if (!got.ok) throw new Error("줄에 서지 못했다");
    await stub.countTurn(got.lease, 15);
    await stub.release(got.lease);
    await store().recordVisit(key, t("2030-01-03T00:00:00Z"), EXPIRES);
    expect(await store().recordConsent(key, ["transfer"], t("2030-01-04T00:00:00Z"), EXPIRES)).toEqual({
      transferAt: "2030-01-04T00:00:00.000Z",
    });
    await store().recordVisit(key, t("2030-01-05T00:00:00Z"), EXPIRES);
    await store().recordConsent(key, ["transfer", "records"], t("2030-01-06T00:00:00Z"), EXPIRES);
    await store().revoke(key, t("2030-01-07T00:00:00Z"), EXPIRES);
    await store().revoke(key, t("2030-01-08T00:00:00Z"), EXPIRES);
    await store().recordVisit(key, t("2030-01-09T00:00:00Z"), EXPIRES);
    expect(await store().read(key)).toEqual({
      used: 1,
      firstSeenAt: "2030-01-03T00:00:00.000Z",
      lastSeenAt: "2030-01-09T00:00:00.000Z",
      // 처음 동의한 시각은 바뀌지 않는다
      consent: { transferAt: "2030-01-04T00:00:00.000Z", recordsAt: "2030-01-06T00:00:00.000Z" },
      revokedAt: "2030-01-07T00:00:00.000Z",
    });
  });

  it("동시에 방문과 동의를 적어도 둘 다 남는다", async () => {
    const key = fresh();
    await Promise.all([
      store().recordVisit(key, t("2030-01-03T00:00:00Z"), EXPIRES),
      store().recordConsent(key, ["transfer", "records"], t("2030-01-03T00:00:00Z"), EXPIRES),
      store().revoke(key, t("2030-01-03T00:00:00Z"), EXPIRES),
    ]);
    const state = await store().read(key);
    expect(state.firstSeenAt).toBeDefined();
    expect(state.consent?.recordsAt).toBeDefined();
    expect(state.revokedAt).toBeDefined();
  });

  it("지우기 알람은 초대 만료 + 90일이고, 줄을 받아들여도 그보다 당겨지거나 미뤄지지 않는다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const until = Date.parse(EXPIRES) + 90 * DAY;
    await store().recordVisit(key, t("2030-01-03T00:00:00Z"), EXPIRES);
    await runInDurableObject(stub, async (_i, state) => expect(await state.storage.getAlarm()).toBe(until));
    const got = await stub.acquire(Date.UTC(2030, 0, 10));
    if (!got.ok) throw new Error("줄에 서지 못했다");
    await runInDurableObject(stub, async (_i, state) => expect(await state.storage.getAlarm()).toBe(until));
    // 알람이 울리면 상태를 모두 지운다
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await store().read(key)).toEqual({ used: 0 });
  });

  it("만료를 모르는 줄은 예전처럼 마지막 질문 + 90일에 지운다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const now = Date.UTC(2030, 0, 10);
    await stub.acquire(now);
    await runInDurableObject(stub, async (_i, state) => expect(await state.storage.getAlarm()).toBe(now + 90 * DAY));
  });

  it("reset 은 줄과 쓴 턴 수만 비우고 방문, 동의, 회수와 지우기 알람은 남긴다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const got = await stub.acquire(Date.UTC(2030, 0, 2));
    if (!got.ok) throw new Error("줄에 서지 못했다");
    await stub.countTurn(got.lease, 15);
    await stub.release(got.lease);
    await store().recordVisit(key, t("2030-01-03T00:00:00Z"), EXPIRES);
    await store().recordConsent(key, ["transfer", "records"], t("2030-01-03T00:00:00Z"), EXPIRES);
    await store().revoke(key, t("2030-01-04T00:00:00Z"), EXPIRES);
    await store().reset(key);
    const state = await store().read(key);
    expect(state.used).toBe(0);
    expect(state.firstSeenAt).toBe("2030-01-03T00:00:00.000Z");
    expect(state.consent).toEqual({ transferAt: "2030-01-03T00:00:00.000Z", recordsAt: "2030-01-03T00:00:00.000Z" });
    expect(state.revokedAt).toBe("2030-01-04T00:00:00.000Z");
    await runInDurableObject(stub, async (_i, s) => {
      expect(await s.storage.get("gate")).toBeUndefined();
      expect(await s.storage.getAlarm()).toBe(Date.parse(EXPIRES) + 90 * DAY);
    });
    // 지운 뒤 다시 줄에 서면 0 부터 센다
    const again = await stub.acquire(Date.UTC(2030, 0, 5));
    expect(again.ok && again.used).toBe(0);
  });

  it("erase 는 회수만 남기고 나머지를 지운 뒤 5분 뒤 알람이 모두 지운다. 그사이 쓰기는 회수를 이기지 못한다 (리뷰 2)", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const got = await stub.acquire(Date.UTC(2030, 0, 2));
    if (!got.ok) throw new Error("줄에 서지 못했다");
    await stub.countTurn(got.lease, 15);
    await store().recordVisit(key, t("2030-01-03T00:00:00Z"), EXPIRES);
    await store().recordConsent(key, ["transfer", "records"], t("2030-01-03T00:00:00Z"), EXPIRES);
    await store().revoke(key, t("2030-01-04T00:00:00Z"), EXPIRES);
    const before = Date.now();
    await store().erase(key, new Date(before));
    expect(await store().read(key)).toEqual({ used: 0, revokedAt: "2030-01-04T00:00:00.000Z" });
    await runInDurableObject(stub, async (_i, s) => expect(await s.storage.getAlarm()).toBe(before + ERASE_DELAY_MS));

    // 지운 직후 예전 쿠키로 온 확인, 동의, 질문(KV 의 지운 레코드가 다른 곳에서 아직 보인다)
    await store().recordVisit(key, t("2030-01-05T00:00:00Z"), EXPIRES);
    await store().recordConsent(key, ["transfer", "records"], t("2030-01-05T00:00:00Z"), EXPIRES);
    const again = await stub.acquire(Date.UTC(2030, 0, 5));
    if (!again.ok) throw new Error("줄에 서지 못했다");
    expect(await store().countTurn(key, again.lease, 15)).toEqual({ ok: false, reason: "revoked" });
    expect(await store().read(key)).toMatchObject({ used: 0, revokedAt: "2030-01-04T00:00:00.000Z" });
    expect((await store().read(key)).firstSeenAt).toBeUndefined();
    expect((await store().read(key)).consent).toBeUndefined();
    // 알람은 미뤄지지 않고, 울리면 모두 지운다
    await runInDurableObject(stub, async (_i, s) => expect(await s.storage.getAlarm()).toBe(before + ERASE_DELAY_MS));
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await runInDurableObject(stub, async (_i, s) => {
      expect(await s.storage.getAlarm()).toBeNull();
      expect((await s.storage.list()).size).toBe(0);
    });
  });

  it("포기한 턴은 턴마다 한 번만 되돌린다. 다른 턴, 세지 않은 턴, 두 번째 되돌리기는 깎지 않는다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    // 줄이 없으면 상태를 만들지 않는다
    expect(await store().refundTurn(key, "nothing")).toBe(false);
    await runInDurableObject(stub, async (_i, s) => expect((await s.storage.list()).size).toBe(0));
    const a = await stub.acquire(Date.UTC(2030, 0, 2));
    if (!a.ok) throw new Error("줄에 서지 못했다");
    await store().countTurn(key, a.lease, 15);
    await stub.release(a.lease);
    const b = await stub.acquire(Date.UTC(2030, 0, 3));
    if (!b.ok) throw new Error("줄에 서지 못했다");
    await store().countTurn(key, b.lease, 15);
    await stub.release(b.lease);
    // 세지 않은 턴은 되돌릴 몫이 없다
    const c = await stub.acquire(Date.UTC(2030, 0, 4));
    if (!c.ok) throw new Error("줄에 서지 못했다");
    await stub.release(c.lease);
    expect((await store().read(key)).used).toBe(2);
    expect(await store().refundTurn(key, c.lease)).toBe(false);
    // 앞 턴(a)은 마지막으로 센 턴이 아니라 되돌리지 않는다
    expect(await store().refundTurn(key, a.lease)).toBe(false);
    expect(await store().refundTurn(key, b.lease)).toBe(true);
    // 같은 턴의 재시도
    expect(await store().refundTurn(key, b.lease)).toBe(false);
    expect((await store().read(key)).used).toBe(1);
  });

  it("턴 세기는 잠금, 회수, 한도를 한 번에 본다. 동시에 들어와도 한도를 넘지 않는다 (C9K-501)", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const a = await stub.acquire(Date.UTC(2030, 0, 2));
    if (!a.ok) throw new Error("줄에 서지 못했다");
    // 같은 잠금으로 여러 번 불러도 한도 1 을 넘지 않는다
    const counts = await Promise.all(Array.from({ length: 5 }, () => store().countTurn(key, a.lease, 1)));
    expect(counts.filter((r) => r.ok)).toHaveLength(1);
    expect(counts.filter((r) => !r.ok && r.reason === "exhausted")).toHaveLength(4);
    // 다른 잠금은 세지 못한다
    expect(await store().countTurn(key, "other", 15)).toEqual({ ok: false, reason: "lost" });
    // 회수되면 한도가 남아도 세지 못한다
    await store().revoke(key, t("2030-01-02T00:00:00Z"), EXPIRES);
    expect(await store().countTurn(key, a.lease, 15)).toEqual({ ok: false, reason: "revoked" });
    // 줄이 지워진 뒤(기록 지우기)에는 잠금이 없다
    await store().reset(key);
    expect(await store().countTurn(key, a.lease, 15)).toEqual({ ok: false, reason: "lost" });
  });

  it("C9K-501 이전 KV 레코드의 처음 방문과 동의를 처음 적을 때만 이어받는다", async () => {
    const key = fresh();
    await store().recordVisit(key, t("2030-01-05T00:00:00Z"), EXPIRES, "2030-01-01T00:00:00.000Z");
    await store().recordVisit(key, t("2030-01-06T00:00:00Z"), EXPIRES, "2029-01-01T00:00:00.000Z");
    expect(await store().recordConsent(key, ["records"], t("2030-01-05T00:00:00Z"), EXPIRES, { transferAt: "2030-01-01T00:00:00.000Z" })).toEqual({
      transferAt: "2030-01-01T00:00:00.000Z",
      recordsAt: "2030-01-05T00:00:00.000Z",
    });
    // 상태에 동의가 생긴 뒤에는 seed 를 보지 않는다
    expect(await store().recordConsent(key, ["records"], t("2030-01-06T00:00:00Z"), EXPIRES, { transferAt: "2029-01-01T00:00:00.000Z" })).toEqual({
      transferAt: "2030-01-01T00:00:00.000Z",
      recordsAt: "2030-01-05T00:00:00.000Z",
    });
    expect(await store().read(key)).toMatchObject({
      firstSeenAt: "2030-01-01T00:00:00.000Z",
      lastSeenAt: "2030-01-06T00:00:00.000Z",
    });
  });

  it("만료를 읽지 못한 채 방문만 남으면 지금 + 90일에 지운다", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const before = Date.now();
    await store().recordVisit(key, t("2030-01-03T00:00:00Z"), "not-a-date");
    await runInDurableObject(stub, async (_i, s) => {
      const alarm = await s.storage.getAlarm();
      expect(alarm).not.toBeNull();
      expect(alarm!).toBeGreaterThanOrEqual(before + 90 * DAY);
      expect(alarm!).toBeLessThanOrEqual(Date.now() + 90 * DAY);
    });
  });

  it("ChatKeyGate 때 저장된 gate 값을 그대로 읽는다 (배포 뒤 호환)", async () => {
    const key = fresh();
    const stub = stubOf(key);
    const now = Date.UTC(2030, 0, 10);
    // 예전 클래스가 남긴 모양 그대로: 처리 중인 잠금과 사용 턴 수
    await runInDurableObject(stub, async (_i, s) => {
      await s.storage.put("gate", { used: 3, lease: "old-lease", leaseUntil: now + 60_000, lastAskedAt: now - 1_000 });
    });
    expect(await store().read(key)).toEqual({ used: 3 });
    expect(await stub.acquire(now)).toEqual({ ok: false, reason: "busy" });
    // 처리 중이던 옛 턴은 잠금을 쥔 채라 세고 풀 수 있다
    expect(await store().countTurn(key, "old-lease", 15)).toEqual({ ok: true, used: 4 });
    expect(await stub.release("old-lease")).toBe(true);
    await store().recordVisit(key, t("2030-01-11T00:00:00Z"), EXPIRES);
    expect((await store().read(key)).used).toBe(4);
  });

  it("C9K-471 의 닫힘 표시가 남은 DO 는 처음 닿을 때 회수로 옮기고 표시를 지운다. 알람은 표시를 남긴 때 + 90일을 잇는다 (C9K-501)", async () => {
    for (const kind of ["revoked", "removed"] as const) {
      const key = fresh();
      const stub = stubOf(key);
      const at = Date.UTC(2030, 0, 10);
      await runInDurableObject(stub, async (_i, s) => {
        await s.storage.put("gate", { used: 2, lease: "l1", leaseUntil: at + 60_000, lastAskedAt: at - 5 * DAY });
        await s.storage.put("closed", { kind, at });
      });
      expect(await store().read(key)).toEqual({ used: 2, revokedAt: new Date(at).toISOString() });
      // 회수로 읽으므로 턴을 세지 못한다
      expect(await store().countTurn(key, "l1", 15)).toEqual({ ok: false, reason: "revoked" });
      await stub.reset();
      expect(await store().read(key)).toEqual({ used: 0, revokedAt: new Date(at).toISOString() });
      await runInDurableObject(stub, async (_i, s) => expect(await s.storage.getAlarm()).toBe(at + 90 * DAY));
      // 옮긴 회수는 처음 회수 시각(표시를 남긴 때)으로 남는다. 다시 회수해도 바뀌지 않는다
      await store().revoke(key, t("2030-01-20T00:00:00Z"), EXPIRES);
      expect((await store().read(key)).revokedAt).toBe(new Date(at).toISOString());
      // 표시는 처음 닿을 때 회수로 옮겨지고 지워졌다(처리방침에 없는 항목이 남지 않는다)
      await runInDurableObject(stub, async (_i, s) => expect(await s.storage.get("closed")).toBeUndefined());
    }
  });
});
