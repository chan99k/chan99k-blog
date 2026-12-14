import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { sign } from "../../src/infrastructure/crypto/token";
import { budgetPrefix } from "../../src/infrastructure/kv/KvBudgetLedger";
import { candidateKey } from "../../src/infrastructure/kv/KvCandidateStore";
import type { ExpressionStore } from "../../src/application/ports";
import type { Expression } from "../../src/domain/interview/Expression";
import { createApp } from "../../src/interfaces/http/app";
import { containerFor } from "../../src/interfaces/http/container";
import { CLASSIFY_COST_TURNS, MONTHLY_BUDGET_KRW, COST_PER_TURN_KRW } from "../../src/domain/budget/BudgetPolicy";

const ME = "owner:review@example.com";
const REVIEWER = "rev:review";
const BASE = "https://example.com/api/admin/interview";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const REPORT =
  "<report><summary>총평입니다</summary><strengths>강점입니다</strengths><weaknesses>약점입니다</weaknesses><next>다음 연습입니다</next></report>";
const ANSWER = "운영에서 멈춤이 2초까지 늘어서 힙 덤프를 떠 보고 캐시 크기를 줄였습니다";

let cookie: string;
let reviewerCookie: string;

function mockClaude(text: string) {
  const body =
    `data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })}\n\n` +
    'data: {"type":"message_stop"}\n\n';
  fetchMock
    .get("https://api.anthropic.com")
    .intercept({ path: "/v1/messages", method: "POST" })
    .reply(200, body, { headers: { "content-type": "text/event-stream" } });
}

beforeAll(async () => {
  await env.KEYS.put(ME, JSON.stringify({ role: "owner", key: ME }));
  await env.KEYS.put(
    REVIEWER,
    JSON.stringify({
      role: "reviewer",
      key: REVIEWER,
      company: "테스트회사",
      totalLimit: 15,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      issuedAt: new Date().toISOString(),
    }),
  );
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  cookie = `trial_token=${await sign(ME, env.TOKEN_SIGNING_SECRET)}`;
  reviewerCookie = `trial_token=${await sign(REVIEWER, env.TOKEN_SIGNING_SECRET)}`;
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(async () => {
  const { keys } = await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) });
  await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
});

async function finishInterview(): Promise<string> {
  const created = await SELF.fetch(`${BASE}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ questionId: "java-gc-pause" }),
  });
  const { sessionId } = (await created.json()) as { sessionId: string };
  mockClaude(`수고하셨습니다 ${REPORT}`);
  const res = await SELF.fetch(`${BASE}/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ content: ANSWER }),
  });
  await res.text();
  return sessionId;
}

const classify = (sessionId: string, as = cookie) =>
  SELF.fetch(`${BASE}/review/sessions/${sessionId}/classify`, { method: "POST", headers: { cookie: as } });

const decide = (sessionId: string, candidateId: string, body: unknown, as = cookie) =>
  SELF.fetch(`${BASE}/review/sessions/${sessionId}/candidates/${candidateId}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: as },
    body: JSON.stringify(body),
  });

const ROUTES: [string, string][] = [
  ["GET", "/review"],
  ["POST", `/review/sessions/${UNKNOWN_ID}/classify`],
  ["POST", `/review/sessions/${UNKNOWN_ID}/candidates/c1`],
  ["GET", "/review/expressions"],
  ["POST", `/review/expressions/${UNKNOWN_ID}/c1/unapprove`],
];

describe("승인 API 의 인증 게이팅 (ADR-036, ADR-045 결정 1)", () => {
  it.each(ROUTES)("%s %s 는 쿠키가 없으면 401 이다", async (method, path) => {
    const res = await SELF.fetch(`${BASE}${path}`, { method });
    expect(res.status).toBe(401);
  });

  it.each(ROUTES)("%s %s 는 위조한 토큰이면 401 이다", async (method, path) => {
    const forged = `trial_token=${await sign(ME, "wrong-secret")}`;
    const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { cookie: forged } });
    expect(res.status).toBe(401);
  });

  it.each(ROUTES)("%s %s 는 초대 링크의 쿠키로는 403 이다", async (method, path) => {
    const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { cookie: reviewerCookie } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("ACCESS_FORBIDDEN");
  });

  it("초대 링크의 쿠키로 소유자의 세션을 뽑으려 해도 모델을 부르지 않고 아무것도 쓰지 않는다", async () => {
    const sessionId = await finishInterview();
    // 가로챌 응답을 걸지 않았다. 모델을 부르면 disableNetConnect 로 실패해 다른 상태가 된다
    const res = await classify(sessionId, reviewerCookie);
    expect(res.status).toBe(403);
    expect(await env.DRILLS.get(candidateKey({ keyId: ME, sessionId }))).toBeNull();
  });
});

describe("뽑기, 승인, 다시 보기, 지우기", () => {
  it("한 줄기를 끝까지 지난다", async () => {
    const sessionId = await finishInterview();

    const before = (await (await SELF.fetch(`${BASE}/review`, { headers: { cookie } })).json()) as {
      unclassified: { sessionId: string }[];
    };
    expect(before.unclassified.map((s) => s.sessionId)).toContain(sessionId);

    mockClaude(
      JSON.stringify([
        { turn: 1, quote: "힙 덤프를 떠 보고 캐시 크기를 줄였습니다", text: "덤프로 원인을 찾았습니다." },
        { turn: 1, quote: "없는 구절", text: "지어낸 문단" },
      ]),
    );
    const classified = await classify(sessionId);
    expect(classified.status).toBe(201);
    const { candidates } = (await classified.json()) as { candidates: { id: string; text: string }[] };
    expect(candidates.map((c) => c.text)).toEqual(["덤프로 원인을 찾았습니다."]);

    // 두 번째 뽑기는 모델을 부르지 않고 409 다
    expect((await classify(sessionId)).status).toBe(409);

    const review = (await (await SELF.fetch(`${BASE}/review`, { headers: { cookie } })).json()) as {
      pending: { sessionId: string }[];
    };
    expect(JSON.stringify(review)).not.toContain(ME);

    const approved = await decide(sessionId, "c1", { decision: "approve", text: "고친 문단입니다." });
    expect(approved.status).toBe(200);
    expect(((await approved.json()) as { candidate: { status: string } }).candidate.status).toBe("approved");

    const detail = (await (await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie } })).json()) as {
      candidates: { approvedText: string; evidence: { quote: string } }[];
    };
    expect(detail.candidates).toHaveLength(1);
    expect(detail.candidates[0].approvedText).toBe("고친 문단입니다.");
    expect(detail.candidates[0].evidence.quote).toBe("힙 덤프를 떠 보고 캐시 크기를 줄였습니다");

    const history = (await (await SELF.fetch(`${BASE}/history`, { headers: { cookie } })).json()) as {
      stats: { candidates: { approved: number } };
    };
    expect(history.stats.candidates.approved).toBeGreaterThanOrEqual(1);

    const deleted = await SELF.fetch(`${BASE}/history/${sessionId}`, { method: "DELETE", headers: { cookie } });
    expect(deleted.status).toBe(200);
    expect(await env.DRILLS.get(candidateKey({ keyId: ME, sessionId }))).toBeNull();
  });

  it(`뽑기는 예산을 ${CLASSIFY_COST_TURNS}턴만큼 쓰고, 예산이 다 찼으면 모델을 부르지 않고 503 이다`, async () => {
    const sessionId = await finishInterview();
    const { keys: beforeKeys } = await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) });
    mockClaude("[]");
    expect((await classify(sessionId)).status).toBe(201);
    const { keys: afterKeys } = await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) });
    expect(afterKeys.length - beforeKeys.length).toBe(CLASSIFY_COST_TURNS);

    const other = await finishInterview();
    const full = MONTHLY_BUDGET_KRW / COST_PER_TURN_KRW;
    await Promise.all(
      Array.from({ length: full }, (_, i) => env.COUNTERS.put(`${budgetPrefix(new Date())}fill-${i}`, "1")),
    );
    const res = await classify(other);
    expect(res.status).toBe(503);
    expect(await env.DRILLS.get(candidateKey({ keyId: ME, sessionId: other }))).toBeNull();
  });

  it("모델이 실패하면 502 이고 아무것도 저장하지 않아 다시 누를 수 있다", async () => {
    const sessionId = await finishInterview();
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(403, "Request not allowed");
    expect((await classify(sessionId)).status).toBe(502);
    expect(await env.DRILLS.get(candidateKey({ keyId: ME, sessionId }))).toBeNull();
    mockClaude("[]");
    expect((await classify(sessionId)).status).toBe(201);
  });

  it("모델의 답이 끊긴 JSON 이면 502 이고 저장하지 않아 다시 누를 수 있다", async () => {
    const sessionId = await finishInterview();
    mockClaude('[{"turn":1,"quote":"힙 덤프를 떠 보고 캐시 크기를 줄였습니다","text":"끊긴');
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let res: Response;
    try {
      res = await classify(sessionId);
      // 고정된 분류만 싣는 로그 한 줄(C9K-439). 세션 id, 주체, 모델의 글자는 싣지 않는다
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[review] classifier unreadable reason=noArray"]);
      expect(lines.join("\n")).not.toContain(sessionId);
    } finally {
      spy.mockRestore();
    }
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("CLASSIFIER_UNREADABLE");
    expect(await env.DRILLS.get(candidateKey({ keyId: ME, sessionId }))).toBeNull();
    mockClaude("[]");
    expect((await classify(sessionId)).status).toBe(201);
  });

  it("형식이 틀린 세션 id, 후보 id, 결정은 400 이다", async () => {
    expect((await classify("not-a-uuid")).status).toBe(400);
    expect((await decide(UNKNOWN_ID, "x1", { decision: "discard" })).status).toBe(400);
    expect((await decide(UNKNOWN_ID, "c1", { decision: "maybe" })).status).toBe(400);
    expect((await decide(UNKNOWN_ID, "c1", { decision: "approve", text: 3 })).status).toBe(400);
  });

  it("없는 세션의 후보는 404 다", async () => {
    expect((await decide(UNKNOWN_ID, "c1", { decision: "discard" })).status).toBe(404);
    expect((await classify(UNKNOWN_ID)).status).toBe(404);
  });
});

describe("승인 취소 (C9K-467)", () => {
  const REF = `${UNKNOWN_ID}:c1`;

  /** 표현 파일 저장소를 꽂은 앱. 로컬 서버가 하는 일을 워커 어댑터 위에서 흉내 낸다 */
  function appWithExpressions() {
    const files = new Map<string, Expression>([
      [REF, { ref: REF, approvedAt: "2026-12-03", status: "published", text: "덤프로 원인을 찾았습니다." }],
    ]);
    const writes: string[] = [];
    const expressions: ExpressionStore = {
      list: async () => [...files.values()],
      find: async (ref) => files.get(ref) ?? null,
      setStatus: async (ref, status) => {
        writes.push(`${ref}=${status}`);
        const found = files.get(ref);
        if (found) files.set(ref, { ...found, status });
      },
    };
    const app = createApp({
      resolve: (e) => ({ ...containerFor(e), expressions }),
      fallback: (c) => c.notFound(),
    });
    const call = (method: string, path: string, as: string | null) =>
      app.request(`${BASE}${path}`, { method, headers: as ? { cookie: as } : {} }, env);
    return { files, writes, call };
  }

  it("소유자가 취소하면 표현이 남은 채 draft 로 바뀐다", async () => {
    const { files, call } = appWithExpressions();
    const res = await call("POST", `/review/expressions/${UNKNOWN_ID}/c1/unapprove`, cookie);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { expression: Expression }).expression.status).toBe("draft");
    expect(files.get(REF)?.status).toBe("draft");
    const listed = await call("GET", "/review/expressions", cookie);
    expect(((await listed.json()) as { expressions: Expression[] }).expressions.map((e) => e.status)).toEqual(["draft"]);
  });

  it.each([
    ["쿠키 없음", null, 401],
    ["초대 링크의 쿠키", "reviewer", 403],
  ])("%s 이면 거부하고 파일을 건드리지 않는다", async (_label, who, status) => {
    const { files, writes, call } = appWithExpressions();
    const as = who === "reviewer" ? reviewerCookie : null;
    expect((await call("POST", `/review/expressions/${UNKNOWN_ID}/c1/unapprove`, as)).status).toBe(status);
    expect((await call("GET", "/review/expressions", as)).status).toBe(status);
    expect(writes).toEqual([]);
    expect(files.get(REF)?.status).toBe("published");
  });

  it("위조한 토큰이면 401 이고 파일을 건드리지 않는다", async () => {
    const { writes, call } = appWithExpressions();
    const forged = `trial_token=${await sign(ME, "wrong-secret")}`;
    expect((await call("POST", `/review/expressions/${UNKNOWN_ID}/c1/unapprove`, forged)).status).toBe(401);
    expect(writes).toEqual([]);
  });

  it("없는 표현은 404, 모양이 틀린 id 는 400 이다", async () => {
    const { writes, call } = appWithExpressions();
    const missing = await call("POST", `/review/expressions/${UNKNOWN_ID}/c2/unapprove`, cookie);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toBe("EXPRESSION_NOT_FOUND");
    expect((await call("POST", `/review/expressions/${UNKNOWN_ID}/x1/unapprove`, cookie)).status).toBe(400);
    expect((await call("POST", "/review/expressions/not-a-uuid/c1/unapprove", cookie)).status).toBe(400);
    expect(writes).toEqual([]);
  });

  it("소유자가 FAQ 로 올리면 새 FAQ 파일이 201 로 생기고, 같은 slug 는 409 다", async () => {
    const files = new Map<string, string>();
    const expression: Expression = { ref: REF, approvedAt: "2026-12-03", status: "published", text: "덤프로 원인을 찾았습니다." };
    const expressions: ExpressionStore = {
      list: async () => [expression],
      find: async (ref) => (ref === REF ? expression : null),
      setStatus: async () => {},
    };
    const faqDrafts = {
      create: async (slug: string, body: string) => {
        if (files.has(slug)) return false;
        files.set(slug, body);
        return true;
      },
    };
    const app = createApp({
      resolve: (e) => ({ ...containerFor(e), expressions, faqDrafts }),
      fallback: (c) => c.notFound(),
    });
    const post = (body: unknown, as: string | null = cookie, candidate = "c1") =>
      app.request(
        `${BASE}/review/expressions/${UNKNOWN_ID}/${candidate}/faq`,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...(as ? { cookie: as } : {}) },
          body: JSON.stringify(body),
        },
        env,
      );
    const ok = await post({ slug: "gc-pause", question: "GC 멈춤은?" });
    expect(ok.status).toBe(201);
    expect(await ok.json()).toEqual({ slug: "gc-pause" });
    expect(files.get("gc-pause")).toContain("status: draft");
    const again = await post({ slug: "gc-pause", question: "GC 멈춤은?" });
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe("FAQ_EXISTS");
    expect((await post({ slug: 1, question: "q" })).status).toBe(400);
    expect((await post({ slug: "a", question: "q" }, null)).status).toBe(401);
    expect((await post({ slug: "b", question: "q" }, reviewerCookie)).status).toBe(403);
    expect((await post({ slug: "c", question: "q" }, cookie, "x1")).status).toBe(400);
    expect([...files.keys()]).toEqual(["gc-pause"]);
  });

  it("워커(표현 저장소 없음)에서는 소유자에게도 404 다. 표현 파일은 git 에 있어 워커가 쓸 곳이 없다", async () => {
    const faq = await SELF.fetch(`${BASE}/review/expressions/${UNKNOWN_ID}/c1/faq`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ slug: "a", question: "q" }),
    });
    expect(faq.status).toBe(404);
    expect((await SELF.fetch(`${BASE}/review/expressions`, { headers: { cookie } })).status).toBe(404);
    const res = await SELF.fetch(`${BASE}/review/expressions/${UNKNOWN_ID}/c1/unapprove`, { method: "POST", headers: { cookie } });
    expect(res.status).toBe(404);
  });
});
