import { describe, it, expect, vi, afterEach } from "vitest";
import {
  barPercents,
  deleteHistory,
  listHistory,
  listDrillDays,
  readHistory,
  reloadAfterFailedDelete,
  seoulDay,
  topicLabel,
} from "./historyApi";
import { ApiError, needsOwnerLogin } from "./interviewApi";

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
});

const ID = "11111111-2222-4333-8444-555555555555";

describe("historyApi", () => {
  it("목록은 owner 경로를 쿠키와 함께 GET 한다", async () => {
    const fetch = mockFetch(json(200, { sessions: [], stats: { total: 0, weekly: [], topics: [] } }));
    const body = await listHistory();
    expect(body.stats.total).toBe(0);
    expect(fetch).toHaveBeenCalledWith("/api/admin/interview/history", { credentials: "include" });
  });

  it("오늘의 질문 기록은 records 를 꺼내 돌려준다", async () => {
    const fetch = mockFetch(json(200, { records: [{ date: "2026-09-23", postSlug: "a", turns: [] }] }));
    expect(await listDrillDays()).toEqual([{ date: "2026-09-23", postSlug: "a", turns: [] }]);
    expect(fetch).toHaveBeenCalledWith("/api/admin/interview/history/drills", { credentials: "include" });
  });

  it("상세는 세션 id 경로를 GET 한다", async () => {
    const fetch = mockFetch(json(200, { session: { sessionId: ID }, messages: [], report: null, candidates: [] }));
    await readHistory(ID);
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/history/${ID}`, { credentials: "include" });
  });

  it("지우기는 같은 경로에 DELETE 를 보내고 지운 뒤의 요약을 돌려준다", async () => {
    const fetch = mockFetch(json(200, { session: { sessionId: ID, deletedAt: "2026-12-03T00:00:00.000Z" } }));
    const session = await deleteHistory(ID);
    expect(session.deletedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/history/${ID}`, {
      method: "DELETE",
      credentials: "include",
    });
  });

  it("지우기가 실패한 뒤 상세를 다시 읽어 저장소에 남은 모습을 돌려준다", async () => {
    // 원문은 지워졌고 리포트를 지우다 실패한 경우. 화면이 지워진 원문을 계속 보여 주면 안 된다
    const fresh = {
      session: { sessionId: ID, deletedAt: null, hasTranscript: true, hasReport: true },
      messages: null,
      report: { summary: "총평" },
      candidates: [],
      unreadable: ["transcript"],
      unavailable: [],
    };
    const fetch = mockFetch(json(200, fresh));
    expect(await reloadAfterFailedDelete(ID)).toEqual(fresh);
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/history/${ID}`, { credentials: "include" });
  });

  it("다시 읽기도 실패하면 null 이고 던지지 않는다", async () => {
    mockFetch(json(500, { error: "INTERNAL_ERROR" }));
    expect(await reloadAfterFailedDelete(ID)).toBeNull();
  });

  it("세션 id 는 경로에 넣기 전에 인코딩한다", async () => {
    const fetch = mockFetch(json(400, { error: "VALIDATION_ERROR" }));
    await readHistory("../x?y").catch(() => undefined);
    expect(fetch.mock.calls[0][0]).toBe("/api/admin/interview/history/..%2Fx%3Fy");
  });

  it.each([
    [401, "INVALID_KEY"],
    [403, "ACCESS_FORBIDDEN"],
  ])("%i %s 는 로그인이 필요한 실패로 읽힌다", async (status, code) => {
    mockFetch(json(status, { error: code, message: "거부" }));
    const err = await listHistory().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code, status });
    expect(needsOwnerLogin(err)).toBe(true);
  });

  it("없는 기록은 RECORD_NOT_FOUND 로 던진다", async () => {
    mockFetch(json(404, { error: "RECORD_NOT_FOUND", message: "없음" }));
    const err = await deleteHistory(ID).catch((e) => e);
    expect(err).toMatchObject({ code: "RECORD_NOT_FOUND", status: 404 });
    expect(needsOwnerLogin(err)).toBe(false);
  });
});

describe("표시용 계산", () => {
  it("주제 이름을 화면 문구로 바꾼다", () => {
    expect(topicLabel("infra")).toBe("인프라");
    expect(topicLabel("unknown")).toBe("기타");
    // 워커가 화면보다 새 판이라 모르는 주제가 온 경우
    expect(topicLabel("cooking")).toBe("기타");
    expect(topicLabel("toString")).toBe("기타");
  });

  it("ISO 시각을 서울 날짜로 바꾼다", () => {
    expect(seoulDay("2026-12-01T16:30:00.000Z")).toBe("2026-12-02");
    expect(seoulDay("엉뚱한 값")).toBe("엉뚱한 값");
  });

  it("막대 길이는 가장 많은 주를 100 으로 잡는다", () => {
    expect(barPercents([0, 1, 4, 2])).toEqual([0, 25, 100, 50]);
    expect(barPercents([0, 0])).toEqual([0, 0]);
    expect(barPercents([])).toEqual([]);
  });
});
