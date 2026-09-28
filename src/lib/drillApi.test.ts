import { describe, it, expect, vi, afterEach } from "vitest";
import { enterDrill, openDrill, sendDrillTurn } from "./drillApi";
import { ApiError } from "./interviewApi";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function mockFetch(...responses: Response[]) {
  const fn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => responses.shift() ?? json(500, {}),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("drillApi", () => {
  it("enterDrill은 날짜 경로를 쿠키와 함께 GET한다", async () => {
    const fetch = mockFetch(json(200, { drill: { status: "open" }, messages: [] }));

    const body = await enterDrill("2026-09-28");

    expect(body.drill.status).toBe("open");
    expect(fetch).toHaveBeenCalledWith("/api/admin/drill/2026-09-28", { credentials: "include" });
  });

  it("오류 본문은 ApiError(code, status)가 된다", async () => {
    mockFetch(json(404, { error: "DRILL_NOT_FOUND", message: "없음" }));

    const err = await enterDrill("2026-09-01").catch((e) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: "DRILL_NOT_FOUND", status: 404 });
  });

  it("openDrill은 open 경로로 POST한다", async () => {
    const fetch = mockFetch(json(200, { drill: { status: "pending" }, created: true }));

    await openDrill();

    expect(fetch.mock.calls[0][0]).toBe("/api/admin/drill/open");
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "include" });
  });

  it("sendDrillTurn은 턴 경로로 content를 보낸다", async () => {
    const fetch = mockFetch(new Response("data: {}\n\n", { status: 200 }));

    await sendDrillTurn("2026-09-28", "시작");

    expect(fetch.mock.calls[0][0]).toBe("/api/admin/drill/2026-09-28/turn");
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      content: "시작",
    });
  });

  it("상류 실패(CLAUDE_API_ERROR)는 다시 보낸다", async () => {
    vi.useFakeTimers();
    const fetch = mockFetch(
      json(502, { error: "CLAUDE_API_ERROR" }),
      new Response("data: {}\n\n", { status: 200 }),
    );

    const pending = sendDrillTurn("2026-09-28", "답");
    await vi.runAllTimersAsync();
    const res = await pending;

    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("끝난 질문(DRILL_NOT_OPEN)은 다시 보내지 않는다", async () => {
    const fetch = mockFetch(json(409, { error: "DRILL_NOT_OPEN" }));

    await expect(sendDrillTurn("2026-09-28", "답")).rejects.toMatchObject({
      code: "DRILL_NOT_OPEN",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
