import { describe, it, expect, vi, beforeEach } from "vitest";
import { verify, createSession, sendMessage, ApiError } from "./client";

beforeEach(() => vi.restoreAllMocks());

describe("verify", () => {
  it("성공 시 tier 정보를 반환하고 credentials:include로 호출", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ tier: "trial", dailyRemaining: 5, monthlyRemaining: 50 }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await verify("KEY-1");
    expect(res.tier).toBe("trial");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/trial/verify");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body)).toEqual({ key: "KEY-1" });
  });

  it("401이면 ApiError(code=INVALID_KEY)로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "INVALID_KEY", message: "유효하지 않은 키입니다" }), { status: 401 }),
    ));
    await expect(verify("bad")).rejects.toMatchObject({ code: "INVALID_KEY", status: 401 });
  });
});

describe("createSession", () => {
  it("201의 sessionId를 반환", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ sessionId: "s-1", phase: 1, status: "active" }), { status: 201 }),
    ));
    const res = await createSession();
    expect(res.sessionId).toBe("s-1");
  });
});

describe("sendMessage", () => {
  it("raw Response를 반환(SSE body 소비는 호출부 담당)", async () => {
    const resp = new Response("data: {}\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
    const fetchMock = vi.fn().mockResolvedValue(resp);
    vi.stubGlobal("fetch", fetchMock);
    const out = await sendMessage("s-1", "안녕");
    expect(out).toBe(resp);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/interview/sessions/s-1/messages");
    expect(JSON.parse(init.body)).toEqual({ content: "안녕" });
  });

  it("비-2xx면 body를 읽어 ApiError로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "RATE_LIMIT", message: "한도 초과" }), { status: 429 }),
    ));
    await expect(sendMessage("s-1", "안녕")).rejects.toMatchObject({ code: "RATE_LIMIT", status: 429 });
  });
});
