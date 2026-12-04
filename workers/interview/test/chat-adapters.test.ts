import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChatModelEvent } from "../src/application/ports";
import { eventsOf, parseChatStream, toRequestBody } from "../src/infrastructure/claude/ClaudeChatModel";
import { chatBudgetPrefix, kvChatLedger } from "../src/infrastructure/kv/KvChatLedger";
import { kvPublicCorpus } from "../src/infrastructure/kv/KvPublicCorpus";
import { budgetPrefix, kvBudgetLedger } from "../src/infrastructure/kv/KvBudgetLedger";
import { BUNDLE, RETRY_DOC } from "./fixtures/chat";

const NOW = new Date("2026-12-03T00:00:00Z");

describe("KvChatLedger: 채팅 몫 장부", () => {
  beforeEach(async () => {
    for (const prefix of [chatBudgetPrefix(NOW), budgetPrefix(NOW)]) {
      const { keys } = await env.COUNTERS.list({ prefix });
      await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
    }
  });

  it("잡아 둔 금액은 지출에 들어가고, 정산하면 실제 금액으로 바뀐다", async () => {
    const ledger = kvChatLedger(env.COUNTERS);
    const r = await ledger.reserve(250, NOW);
    expect(await ledger.spent(NOW)).toBe(250);
    await ledger.settle(r, 3.78, NOW);
    expect(await ledger.spent(NOW)).toBe(3.78);
  });

  it("환불하면 잡아 둔 금액이 사라진다. 두 번 환불해도 조용하다", async () => {
    const ledger = kvChatLedger(env.COUNTERS);
    const r = await ledger.reserve(250, NOW);
    await ledger.release(r);
    await ledger.release(r);
    expect(await ledger.spent(NOW)).toBe(0);
  });

  it("동시에 잡아도 금액이 유실되지 않는다", async () => {
    const ledger = kvChatLedger(env.COUNTERS);
    await Promise.all(Array.from({ length: 10 }, () => ledger.reserve(1.5, NOW)));
    expect(await ledger.spent(NOW)).toBe(15);
  });

  it("면접 장부와 섞이지 않는다", async () => {
    await kvChatLedger(env.COUNTERS).reserve(250, NOW);
    expect(await kvBudgetLedger(env.COUNTERS).spent(NOW)).toBe(0);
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
