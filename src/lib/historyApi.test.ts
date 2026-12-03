import { describe, it, expect, vi, afterEach } from "vitest";
import {
  barPercents,
  deleteHistory,
  deleteThenRefresh,
  refreshAfterUnreadableDelete,
  runAfterDelete,
  AFTER_DELETE_FAILED,
  confirmsCleared,
  hasLeftoverCandidates,
  type HistoryDetail,
  type SessionSummary,
  listHistory,
  listDrillDays,
  readHistory,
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
    expect(session?.deletedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/history/${ID}`, {
      method: "DELETE",
      credentials: "include",
    });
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

describe("손상된 기록의 지우기", () => {
  it("깨진 기록을 통째로 치운 지우기는 요약 없이 null 을 돌려준다", async () => {
    mockFetch(json(200, { session: null }));
    expect(await deleteHistory(ID)).toBeNull();
  });

});

describe("상세 화면의 지우기", () => {
  const detail = {
    session: { sessionId: ID, deletedAt: null },
    messages: [{ role: "assistant", content: "질문" }],
    report: { summary: "총평" },
    candidates: [],
    unreadable: [],
    unavailable: [],
  } as never;

  const deletedSession = { sessionId: ID, deletedAt: "2026-12-03T00:00:00.000Z" };

  it("성공하면 상세를 다시 불러 지운 뒤의 상태를 돌려준다. 남은 후보를 화면이 지어내지 않는다 (C9K-441)", async () => {
    const fresh = {
      session: deletedSession,
      messages: null,
      report: null,
      candidates: null,
      leftoverCandidates: true,
      unreadable: [],
      unavailable: [],
    };
    const fetch = mockFetch(json(200, { session: deletedSession }), json(200, fresh));
    const outcome = await deleteThenRefresh(ID, detail);
    expect(outcome).toEqual({ ok: true, session: deletedSession, detail: fresh });
    expect(fetch.mock.calls[1]).toEqual([`/api/admin/interview/history/${ID}`, { credentials: "include" }]);
  });

  it("성공 뒤 다시 부르기가 실패하면 후보를 지웠는지 모른다고 돌려준다. 함께 지웠다고 단정하지 않는다", async () => {
    mockFetch(json(200, { session: deletedSession }), json(500, { error: "INTERNAL_ERROR" }));
    const outcome = await deleteThenRefresh(ID, detail);
    expect(outcome).toEqual({
      ok: true,
      session: deletedSession,
      detail: {
        session: deletedSession,
        messages: null,
        report: null,
        candidates: null,
        leftoverCandidates: false,
        unreadable: [],
        unavailable: ["candidates"],
      },
    });
  });

  it("손상된 기록을 통째로 치웠으면 다시 부르지 않는다", async () => {
    const fetch = mockFetch(json(200, { session: null }));
    expect(await deleteThenRefresh(ID, detail)).toEqual({ ok: true, session: null, detail: null });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("실패하면 상세를 다시 불러 지금 남은 것을 보여 준다(이미 사라진 원문을 그대로 두지 않는다)", async () => {
    const fresh = {
      session: { sessionId: ID, deletedAt: null },
      messages: null,
      report: { summary: "총평" },
      candidates: [],
      unreadable: ["transcript"],
      unavailable: [],
    };
    const fetch = mockFetch(json(500, { error: "INTERNAL_ERROR", message: "서버 내부 오류" }), json(200, fresh));
    const outcome = await deleteThenRefresh(ID, detail);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toMatchObject({ code: "INTERNAL_ERROR" });
    expect(outcome.detail).toEqual(fresh);
    expect(fetch.mock.calls[1]).toEqual([`/api/admin/interview/history/${ID}`, { credentials: "include" }]);
  });

  it("다시 부르기도 실패하면 지금 내용을 모른다고 보여 준다. 예전 원문을 남기지 않는다", async () => {
    mockFetch(json(500, { error: "INTERNAL_ERROR" }), json(500, { error: "INTERNAL_ERROR" }));
    const outcome = await deleteThenRefresh(ID, detail);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.detail).toMatchObject({
      messages: null,
      report: null,
      candidates: null,
      unreadable: [],
      unavailable: ["transcript", "report", "candidates"],
    });
  });
});

describe("지운 면접에 남은 후보 (C9K-438)", () => {
  const session = {
    sessionId: ID,
    questionId: "q",
    question: "질문",
    topic: "java",
    startedAt: "2026-12-02T01:00:00.000Z",
    endedAt: "2026-12-02T01:20:00.000Z",
    turnCount: 1,
    hasTranscript: false,
    hasReport: false,
    deletedAt: "2026-12-02T02:00:00.000Z",
  } as HistoryDetail["session"];
  const detail = (over: Partial<HistoryDetail>): HistoryDetail => ({
    session,
    messages: null,
    report: null,
    candidates: null,
    ...over,
  });

  it("지운 세션에 후보가 남았다고 하면 치우기를 보여 준다", () => {
    expect(hasLeftoverCandidates(detail({ leftoverCandidates: true }))).toBe(true);
  });

  it("남지 않았거나, 예전 워커라 모르거나, 지우지 않은 세션이면 보여 주지 않는다", () => {
    expect(hasLeftoverCandidates(detail({ leftoverCandidates: false }))).toBe(false);
    expect(hasLeftoverCandidates(detail({}))).toBe(false);
    expect(
      hasLeftoverCandidates(detail({ session: { ...session, deletedAt: null }, leftoverCandidates: true })),
    ).toBe(false);
  });

  it("치우기는 같은 지우기 경로에 DELETE 를 보낸다", async () => {
    const after = detail({ leftoverCandidates: false, unreadable: [], unavailable: [] });
    const fetch = mockFetch(json(200, { session }), json(200, after));
    const outcome = await deleteThenRefresh(ID, detail({ leftoverCandidates: true }));
    expect(outcome).toEqual({ ok: true, session, detail: after });
    expect(fetch).toHaveBeenCalledWith(
      `/api/admin/interview/history/${ID}`,
      expect.objectContaining({ method: "DELETE" }),
    );
  });
});

describe("남은 후보를 치웠다고 말해도 되는가 (PR #33 리뷰)", () => {
  const session = {
    sessionId: ID,
    questionId: "q",
    question: "질문",
    topic: "java",
    startedAt: "2026-12-02T01:00:00.000Z",
    endedAt: "2026-12-02T01:20:00.000Z",
    turnCount: 1,
    hasTranscript: false,
    hasReport: false,
    deletedAt: "2026-12-02T02:00:00.000Z",
  } as HistoryDetail["session"];
  const after = (over: Partial<HistoryDetail>): HistoryDetail => ({
    session,
    messages: null,
    report: null,
    candidates: null,
    leftoverCandidates: false,
    unreadable: [],
    unavailable: [],
    ...over,
  });

  it("다시 읽은 상세에 남은 후보가 없을 때만 치웠다고 말한다", () => {
    expect(confirmsCleared(after({}))).toBe(true);
  });

  it("여전히 남아 있으면 치웠다고 하지 않는다", () => {
    expect(confirmsCleared(after({ leftoverCandidates: true }))).toBe(false);
  });

  it("확인하지 못했으면(다시 부르기 실패나 저장소 실패) 치웠다고 하지 않는다", () => {
    expect(confirmsCleared(after({ unavailable: ["candidates"] }))).toBe(false);
  });

  it("지우기 뒤 다시 부르기가 실패한 결과도 치웠다고 하지 않는다", async () => {
    mockFetch(json(200, { session }), json(500, { error: "INTERNAL_ERROR" }));
    const outcome = await deleteThenRefresh(ID, after({ leftoverCandidates: true }));
    expect(outcome.ok && outcome.detail !== null && confirmsCleared(outcome.detail)).toBe(false);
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

describe("refreshAfterUnreadableDelete (C9K-451)", () => {
  const SID = "11111111-1111-4111-8111-111111111111";
  const summary = { sessionId: SID, deletedAt: "2026-12-03T00:00:00.000Z" } as unknown as SessionSummary;
  const detail: HistoryDetail = {
    session: summary,
    messages: null,
    report: null,
    candidates: null,
    unreadable: [],
    unavailable: [],
  };

  it("손상된 기록을 통째로 치웠으면 다시 읽지 않고 gone 이다", async () => {
    const fetch = mockFetch();
    expect(await refreshAfterUnreadableDelete(SID, null)).toEqual({ kind: "gone" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("그 사이 고쳐진 기록은 지운 뒤의 상세를 돌려준다", async () => {
    mockFetch(json(200, detail));
    expect(await refreshAfterUnreadableDelete(SID, summary)).toEqual({ kind: "detail", detail });
  });

  it("지우기는 성공했는데 다시 읽기가 실패해도 던지지 않는다. 지우기 오류로 보이면 안 된다", async () => {
    mockFetch(json(500, { error: "INTERNAL_ERROR", message: "저장소 실패" }));
    expect(await refreshAfterUnreadableDelete(SID, summary)).toEqual({ kind: "reloadFailed", message: expect.any(String), login: false });
  });

  it("다시 읽기가 로그인 만료(401)로 실패하면 login 으로 알린다", async () => {
    mockFetch(json(401, { error: "ACCESS_REQUIRED", message: "로그인" }));
    expect(await refreshAfterUnreadableDelete(SID, summary)).toEqual({ kind: "reloadFailed", message: expect.any(String), login: true });
  });
});

describe("runAfterDelete (C9K-452)", () => {
  it("뒤처리가 끝나면 null 이다(동기, 비동기 모두)", async () => {
    expect(await runAfterDelete(() => {})).toBeNull();
    expect(await runAfterDelete(async () => {})).toBeNull();
  });

  it("뒤처리가 던져도 rejection 으로 새지 않고 문구를 돌려준다. 지웠다는 사실이 먼저 나온다", async () => {
    expect(await runAfterDelete(() => { throw new Error("secret detail"); })).toBe(AFTER_DELETE_FAILED);
    expect(await runAfterDelete(async () => { throw new Error("secret detail"); })).toBe(AFTER_DELETE_FAILED);
    expect(AFTER_DELETE_FAILED).toContain("지웠");
    expect(AFTER_DELETE_FAILED).not.toContain("secret");
  });
});
