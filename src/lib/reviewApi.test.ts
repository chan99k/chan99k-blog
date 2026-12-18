import { describe, it, expect, vi, afterEach } from "vitest";
import { MAX_CANDIDATE_CHARS } from "@interview-domain/interview/Candidate";
import {
  candidateKey,
  decideInList,
  approvalOf,
  emptyReason,
  truncatedNote,
  approvalSummary,
  classifySession,
  decideCandidate,
  listReview,
  listExpressions,
  refParts,
  unapproveExpression,
  promoteExpressionToFaq,
  MAX_APPROVED_CHARS,
  statusLabel,
  type ReviewGroup,
  type ReviewList,
} from "./reviewApi";
import { ApiError, needsOwnerLogin } from "./interviewApi";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function mockFetch(...responses: Response[]) {
  const fn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => responses.shift() ?? json(500, {}));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const ID = "11111111-2222-4333-8444-555555555555";

describe("reviewApi", () => {
  it("목록은 owner 경로를 쿠키와 함께 GET 한다", async () => {
    const fetch = mockFetch(json(200, { pending: [], unclassified: [] }));
    expect(await listReview()).toEqual({ pending: [], unclassified: [] });
    expect(fetch).toHaveBeenCalledWith("/api/admin/interview/review", { credentials: "include" });
  });

  it("뽑기는 세션 경로에 POST 한다", async () => {
    const fetch = mockFetch(json(201, { candidates: [], truncated: false }));
    await classifySession(ID);
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/review/sessions/${ID}/classify`, {
      method: "POST",
      credentials: "include",
    });
  });

  it("결정은 후보 경로에 JSON 으로 보내고 바뀐 후보를 돌려준다", async () => {
    const fetch = mockFetch(json(200, { candidate: { id: "c1", status: "discarded" } }));
    const candidate = await decideCandidate(ID, "c1", { decision: "discard" });
    expect(candidate.status).toBe("discarded");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`/api/admin/interview/review/sessions/${ID}/candidates/c1`);
    expect(init?.body).toBe('{"decision":"discard"}');
  });

  it("초대 링크의 쿠키로 받은 403 은 로그인 안내로 이어진다", async () => {
    mockFetch(json(403, { error: "ACCESS_FORBIDDEN", message: "소유자 전용" }));
    const error = await listReview().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(needsOwnerLogin(error)).toBe(true);
  });
});

describe("approvalOf", () => {
  it("고치지 않았으면 글을 싣지 않는다. 앞뒤 공백만 다른 것도 같다", () => {
    expect(approvalOf("초안", "초안")).toEqual({ decision: "approve" });
    expect(approvalOf("초안", " 초안\n")).toEqual({ decision: "approve" });
  });

  it("고쳤으면 고친 글을 싣는다", () => {
    expect(approvalOf("초안", "고친 글")).toEqual({ decision: "approve", text: "고친 글" });
  });
});

describe("statusLabel / approvalSummary", () => {
  it("상태를 우리말로, 모르는 상태는 그대로 보여 준다", () => {
    expect(["pending", "approved", "discarded", "later"].map(statusLabel)).toEqual(["대기 중", "승인됨", "버림", "later"]);
  });

  it("승인 비율은 전체 후보에 대한 승인이고, 후보가 없으면 줄이 없다", () => {
    expect(approvalSummary({ total: 4, approved: 1, pending: 2, discarded: 1 })).toBe(
      "표현 후보 4개 가운데 1개 승인 (25%), 대기 2개, 버림 1개",
    );
    expect(approvalSummary({ total: 0, approved: 0, pending: 0, discarded: 0 })).toBeNull();
    expect(approvalSummary(null)).toBeNull();
    expect(approvalSummary(undefined)).toBeNull();
  });

  it("화면의 글자 수 상한이 워커와 같다", () => {
    expect(MAX_APPROVED_CHARS).toBe(MAX_CANDIDATE_CHARS);
  });
});

describe("emptyReason", () => {
  it("버린 항목이 있으면 그 수와 이유를 말한다", () => {
    expect(emptyReason(2)).toContain("2개는 근거가 답변에 그대로 있지 않거나");
    expect(emptyReason(0)).toBe("고를 문단이 없었습니다.");
    expect(emptyReason(undefined)).toBe("고를 문단이 없었습니다.");
  });
});

describe("truncatedNote", () => {
  it("잘렸을 때만 몇 턴을 봤는지 말한다", () => {
    expect(truncatedNote(true, 2)).toBe("답변이 길어 앞의 2턴만 보고 뽑았습니다. 뒤의 답은 보지 않았습니다.");
    expect(truncatedNote(true, null)).toContain("앞의 몇 턴만");
    expect(truncatedNote(false, 2)).toBeNull();
    expect(truncatedNote(undefined, undefined)).toBeNull();
  });
});

describe("decideInList (C9K-451)", () => {
  const cand = (id: string) => ({ id }) as unknown as ReviewGroup["candidates"][number];
  const list = (): ReviewList => ({
    pending: [
      { sessionId: "s1", session: null, candidates: [cand("a"), cand("b")] },
      { sessionId: "s2", session: null, candidates: [cand("c")] },
    ],
    unclassified: [],
  });

  it("정한 카드를 빼고 화면 순서의 다음 카드로 포커스를 준다", () => {
    const r = decideInList(list(), "s1", "a");
    expect(r.focusKey).toBe(candidateKey("s1", "b"));
    expect(r.list.pending[0].candidates.map((c) => c.id)).toEqual(["b"]);
  });

  it("마지막 카드였으면 앞 카드로, 남은 카드가 없으면 null 이다", () => {
    expect(decideInList(list(), "s2", "c").focusKey).toBe(candidateKey("s1", "b"));
    const one: ReviewList = { pending: [{ sessionId: "s", session: null, candidates: [cand("x")] }], unclassified: [] };
    const r = decideInList(one, "s", "x");
    expect(r.focusKey).toBeNull();
    expect(r.list.pending).toEqual([]);
  });

  it("연달아 정할 때 앞의 결과 위에 쌓으면 대상이 사라지지 않는다", () => {
    const first = decideInList(list(), "s1", "a");
    const second = decideInList(first.list, "s1", "b");
    expect(second.focusKey).toBe(candidateKey("s2", "c"));
    expect(second.list.pending.map((g) => g.sessionId)).toEqual(["s2"]);
  });

  it("낡은 목록으로 두 번째를 고르면 이미 정한 카드를 다음 대상으로 삼는다(그래서 화면은 최신 목록을 쓴다)", () => {
    const stale = list();
    decideInList(stale, "s1", "b");
    expect(decideInList(stale, "s1", "a").focusKey).toBe(candidateKey("s1", "b"));
  });

  it("목록에 없는 카드면 목록을 그대로 두고 null 이다", () => {
    const r = decideInList(list(), "s1", "zzz");
    expect(r.focusKey).toBeNull();
    expect(r.list.pending).toHaveLength(2);
  });
});

describe("승인 취소 (C9K-467)", () => {
  it("목록은 표현 경로를 GET 하고, 워커의 404 는 null(로컬 전용)이다", async () => {
    const fetch = mockFetch(json(200, { expressions: [] }), json(404, { error: "NOT_FOUND" }));
    expect(await listExpressions()).toEqual([]);
    expect(fetch).toHaveBeenCalledWith("/api/admin/interview/review/expressions", { credentials: "include" });
    expect(await listExpressions()).toBeNull();
  });

  it("목록의 403 은 던져서 로그인 안내로 이어진다", async () => {
    mockFetch(json(403, { error: "ACCESS_FORBIDDEN", message: "소유자 전용" }));
    const error = await listExpressions().catch((e: unknown) => e);
    expect(needsOwnerLogin(error)).toBe(true);
  });

  it("취소는 세션 id 와 후보 id 로 나눈 경로에 POST 한다", async () => {
    const fetch = mockFetch(json(200, { expression: { ref: `${ID}:c2`, status: "draft" } }));
    const expression = await unapproveExpression(`${ID}:c2`);
    expect(expression.status).toBe("draft");
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/review/expressions/${ID}/c2/unapprove`, {
      method: "POST",
      credentials: "include",
    });
  });

  it("FAQ 로 올리기는 slug 와 질문을 JSON 으로 POST 한다 (C9K-436)", async () => {
    const fetch = mockFetch(json(201, { slug: "gc-pause" }));
    expect(await promoteExpressionToFaq(`${ID}:c2`, { slug: "gc-pause", question: "질문" })).toEqual({ slug: "gc-pause" });
    expect(fetch).toHaveBeenCalledWith(`/api/admin/interview/review/expressions/${ID}/c2/faq`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: "gc-pause", question: "질문" }),
    });
  });

  it("FAQ 로 올리기가 409 면 FAQ_EXISTS 로 던지고, ref 모양이 틀리면 요청하지 않는다", async () => {
    mockFetch(json(409, { error: "FAQ_EXISTS", message: "x" }));
    await expect(promoteExpressionToFaq(`${ID}:c1`, { slug: "a", question: "q" })).rejects.toMatchObject({ code: "FAQ_EXISTS" });
    const fetch = mockFetch();
    await expect(promoteExpressionToFaq("../x:c1", { slug: "a", question: "q" })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("ref 모양이 틀리면 요청하지 않는다", async () => {
    const fetch = mockFetch();
    expect(refParts("../x:c1")).toBeNull();
    await expect(unapproveExpression("../x:c1")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
