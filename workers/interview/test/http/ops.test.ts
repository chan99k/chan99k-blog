import { env, SELF, fetchMock } from "cloudflare:test";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sign } from "../../src/infrastructure/crypto/token";
import { budgetPrefix } from "../../src/infrastructure/kv/KvBudgetLedger";
import { BUNDLE, RETRY_DOC } from "../fixtures/chat";

/**
 * 운영 화면 API(C9K-434). 끝 기준:
 * - 소유자가 아닌 요청(초대 쿠키 소지자 포함)은 어떤 메서드와 경로로도 거부된다
 * - 링크의 기록을 지워도 방문 기록(firstSeenAt, lastSeenAt)과 다른 링크의 기록이 남는다
 * - 응답에 초대받은 사람의 질문 본문이 없다(답하지 못한 질문의 문장만 500자까지)
 */
const BASE = "https://example.com/api/admin/ops";
const OWNER = "owner:ops@example.com";
const A = "invite:ops-a";
const B = "invite:ops-b";
/** A 와 접두사가 겹치는 다른 키. 형식상 발급될 수 없지만 저장소에 있다면 A 를 지울 때 걸리면 안 된다 */
const A_COLON = "invite:ops-a:x";
const FUTURE = new Date(Date.now() + 21 * 86400_000).toISOString();
const CONSENT = { transferAt: "2026-12-01T00:00:00Z", recordsAt: "2026-12-01T00:00:00Z" };
const QUESTION_MARKER = "QBODY마커-결제재시도에서-맡은-역할";

const reviewer = (key: string, extra: object = {}) => ({
  role: "reviewer",
  key,
  tier: "sonnet",
  company: `회사-${key}`,
  totalLimit: 15,
  expiresAt: FUTURE,
  issuedAt: "2026-12-01T00:00:00.000Z",
  firstSeenAt: "2026-12-01T01:00:00.000Z",
  lastSeenAt: "2026-12-02T02:00:00.000Z",
  consent: CONSENT,
  ...extra,
});

const turnRecord = (keyId: string, slug: string) => ({
  v: 1,
  keyId,
  date: "2026-12-03",
  usage: { input: 1000, output: 30, cacheRead: 0, cacheWrite: 0 },
  costKrw: 5.5,
  answered: true,
  cites: [
    { kind: "post", slug, pid: "p-why-1" },
    { kind: "post", slug, pid: "p-why-2" },
  ],
});

const cookieFor = async (key: string, ttl?: number) =>
  `trial_token=${await sign(key, env.TOKEN_SIGNING_SECRET, ttl)}`;

const gate = (key: string) => env.INVITE_STATE!.get(env.INVITE_STATE!.idFromName(key));

async function clear(prefix: string, ns: KVNamespace) {
  const { keys } = await ns.list({ prefix });
  await Promise.all(keys.map((k: { name: string }) => ns.delete(k.name)));
}

async function useGate(key: string) {
  const got = await gate(key).acquire(Date.now() - 60_000);
  if (!got.ok) throw new Error("gate busy");
  await gate(key).release(got.lease, true);
}

const sse = (...events: unknown[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const ANSWER = sse(
  { type: "message_start", message: { usage: { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 0 } } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "역할은 백엔드였다 [[b1]]." } },
  { type: "message_delta", usage: { output_tokens: 30 } },
  { type: "message_stop" },
);

let ownerCookie: string;

beforeAll(async () => {
  ownerCookie = await cookieFor(OWNER);
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get("https://api.anthropic.com")
    .intercept({ path: "/v1/messages", method: "POST" })
    .reply(200, ANSWER, { headers: { "content-type": "text/event-stream" } })
    .persist();
});

afterAll(() => fetchMock.deactivate());

beforeEach(async () => {
  for (const p of ["chat-turn:", "unanswered:"]) await clear(p, env.DRILLS);
  for (const p of ["turn:", "budget:"]) await clear(p, env.COUNTERS);
  await clear("invite:", env.KEYS);
  await env.KEYS.put(OWNER, JSON.stringify({ role: "owner", key: OWNER, tier: "sonnet" }));
  await env.KEYS.put(A, JSON.stringify(reviewer(A)));
  await env.KEYS.put(B, JSON.stringify(reviewer(B, { company: "다른회사" })));

  // 링크마다 기록: 턴 기록 2건(A), 1건(B), 1건(A_COLON). 집계 3건(A), 2건(B). 줄 사용 1턴씩
  await env.DRILLS.put(`chat-turn:${A}:2026-12-03:${crypto.randomUUID()}`, JSON.stringify(turnRecord(A, "retry")));
  await env.DRILLS.put(`chat-turn:${A}:2026-12-04:${crypto.randomUUID()}`, JSON.stringify(turnRecord(A, "retry")));
  await env.DRILLS.put(`chat-turn:${B}:2026-12-03:${crypto.randomUUID()}`, JSON.stringify(turnRecord(B, "giftify")));
  await env.DRILLS.put(
    `chat-turn:${A_COLON}:2026-12-03:${crypto.randomUUID()}`,
    JSON.stringify(turnRecord(A_COLON, "other")),
  );
  await env.DRILLS.put(
    `unanswered:2026-W49:${crypto.randomUUID()}`,
    JSON.stringify({ week: "2026-W49", text: "가".repeat(600) }),
  );
  for (let i = 0; i < 3; i++) await env.COUNTERS.put(`turn:${A}:${crypto.randomUUID()}`, "1");
  for (let i = 0; i < 2; i++) await env.COUNTERS.put(`turn:${B}:${crypto.randomUUID()}`, "1");
  await env.COUNTERS.put(`${budgetPrefix(new Date())}${crypto.randomUUID()}`, "1");
  // 줄(Durable Object)의 상태는 테스트 사이에 남는다. 먼저 비운다
  for (const key of [A, B]) await gate(key).reset();
  await useGate(A);
  await useGate(B);
});

const call = (path: string, init: RequestInit = {}, cookie?: string) =>
  SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), ...(cookie ? { cookie } : {}) },
  });

const turnKeys = async (key: string) =>
  (await env.DRILLS.list({ prefix: `chat-turn:${key}:` })).keys
    .map((k: { name: string }) => k.name)
    .filter((n: string) => /^chat-turn:[^:]+:[^:]+:\d{4}-/.test(n) && n.startsWith(`chat-turn:${key}:2`));
const tallyKeys = async (key: string) =>
  (await env.COUNTERS.list({ prefix: `turn:${key}:` })).keys
    .map((k: { name: string }) => k.name)
    .filter((n: string) => n.split(":").length === 4);

const ROUTES: Array<[string, string]> = [
  ["GET", ""],
  ["GET", "/"],
  ["GET", "/summary"],
  ["HEAD", "/summary"],
  ["OPTIONS", "/summary"],
  ["POST", "/summary"],
  ["PUT", "/summary"],
  ["DELETE", "/summary"],
  ["GET", "/summary/"],
  ["GET", "/nope"],
  ["DELETE", `/invites/${A}/records`],
  ["DELETE", `/invites/${encodeURIComponent(A)}/records`],
  ["DELETE", `/invites/${A}`],
  ["POST", `/invites/${A}/records`],
];

describe("소유자 검사: 소유자가 아닌 요청은 운영 API 에 닿지 못한다", () => {
  it.each(ROUTES)("쿠키 없는 %s %s 는 401 이다", async (method, path) => {
    const res = await call(path, { method });
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it.each(ROUTES)("초대 쿠키(동의한 활성 링크)로 %s %s 는 403 이다", async (method, path) => {
    const res = await call(path, { method }, await cookieFor(A));
    expect(res.status).toBe(403);
  });

  it("초대 쿠키의 지우기 시도는 아무것도 지우지 않는다", async () => {
    const cookie = await cookieFor(A);
    expect((await call(`/invites/${A}/records`, { method: "DELETE" }, cookie)).status).toBe(403);
    expect((await call(`/invites/${B}`, { method: "DELETE" }, cookie)).status).toBe(403);
    expect(await turnKeys(A)).toHaveLength(2);
    expect(await tallyKeys(A)).toHaveLength(3);
    expect(await gate(A).used()).toBe(1);
    expect(await env.KEYS.get(B)).not.toBeNull();
    const a = await env.KEYS.get<{ revoked?: boolean }>(A, "json");
    expect(a?.revoked).toBeUndefined();
  });

  it("위조, 만료, 레코드 없는 키, 회수된 초대의 쿠키는 거부된다", async () => {
    expect((await call("/summary", {}, "trial_token=forged.token")).status).toBe(401);
    expect((await call("/summary", {}, await cookieFor(OWNER, -60))).status).toBe(401);
    expect((await call("/summary", {}, await cookieFor("owner:ghost@example.com"))).status).toBe(403);
    await env.KEYS.put("invite:ops-revoked", JSON.stringify(reviewer("invite:ops-revoked", { revoked: true })));
    expect((await call("/summary", {}, await cookieFor("invite:ops-revoked"))).status).toBe(403);
  });

  it("다른 사이트에서 온 사전 요청에 CORS 허락을 내지 않는다", async () => {
    const res = await call(
      `/invites/${A}/records`,
      {
        method: "OPTIONS",
        headers: { origin: "https://evil.example", "access-control-request-method": "DELETE" },
      },
      ownerCookie,
    );
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("access-control-allow-methods")).toBeNull();
  });

  it("접두사를 비튼 경로(대문자, 이중 빗금, 인코딩)는 데이터를 내주지 않는다", async () => {
    for (const url of [
      "https://example.com/API/admin/ops/summary",
      "https://example.com//api/admin/ops/summary",
      "https://example.com/api/admin/%6Fps/summary",
      "https://example.com/api/admin/ops%2Fsummary",
      "https://example.com/api/admin/./ops/summary",
    ]) {
      const res = await SELF.fetch(url, { headers: { cookie: await cookieFor(A) } });
      const text = await res.text();
      expect(res.status, url).not.toBe(200);
      expect(text, url).not.toContain("invites");
    }
  });

  it("소유자 쿠키는 통과하고 응답을 캐시하지 않는다", async () => {
    const res = await call("/summary", {}, ownerCookie);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

interface Summary {
  month: string;
  spend: { chat: { spentKrw: number | null; budgetKrw: number }; interview: { spentKrw: number; budgetKrw: number } };
  invites: Array<Record<string, unknown> & { keyId: string; used: number; remaining: number; topCited: unknown[] }>;
  topCited: Array<{ kind: string; slug: string; turns: number }>;
  unanswered: Array<{ week: string; text: string }>;
}

describe("요약", () => {
  it("두 몫의 지출, 링크별 남은 질문 수와 인용된 글, 답하지 못한 질문을 준다", async () => {
    const res = await call("/summary", {}, ownerCookie);
    const body = (await res.json()) as Summary;
    expect(body.spend.chat).toEqual({ spentKrw: 0, budgetKrw: 10000 });
    expect(body.spend.interview).toEqual({ spentKrw: 25, budgetKrw: 5000 });

    const a = body.invites.find((i) => i.keyId === A)!;
    expect(a).toMatchObject({ company: `회사-${A}`, used: 3, remaining: 12, status: "active", chatTurns: 2, chatCostKrw: 11 });
    expect(a.topCited).toEqual([{ kind: "post", slug: "retry", turns: 2 }]);
    const b = body.invites.find((i) => i.keyId === B)!;
    expect(b).toMatchObject({ used: 2, remaining: 13, chatTurns: 1 });

    expect(body.topCited[0]).toEqual({ kind: "post", slug: "retry", turns: 2 });
    expect(body.unanswered).toHaveLength(1);
    expect([...body.unanswered[0].text]).toHaveLength(500);
  });

  it("줄이 센 사용 턴 수가 KV 집계보다 크면 그쪽으로 남은 수를 센다", async () => {
    await clear(`turn:${B}:`, env.COUNTERS);
    const body = (await (await call("/summary", {}, ownerCookie)).json()) as Summary;
    expect(body.invites.find((i) => i.keyId === B)).toMatchObject({ used: 1, remaining: 14 });
  });

  it("초대받은 사람의 질문 본문은 응답에 없다(답한 질문)", async () => {
    await env.CORPUS.put("public:bundle", JSON.stringify(BUNDLE));
    await env.CORPUS.put("public:doc:post:retry", JSON.stringify(RETRY_DOC));
    const asked = await SELF.fetch("https://example.com/api/chat/ask", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor(B) },
      body: JSON.stringify({ question: QUESTION_MARKER, history: [] }),
    });
    expect(asked.status).toBe(200);
    await asked.text();
    expect(await turnKeys(B)).toHaveLength(2);

    const text = await (await call("/summary", {}, ownerCookie)).text();
    expect(text).not.toContain(QUESTION_MARKER);
    expect(text).not.toContain("역할은 백엔드였다");
    const body = JSON.parse(text) as Summary;
    const keys = Object.keys(body.invites.find((i) => i.keyId === B)!).sort();
    expect(keys).toEqual(
      [
        "chatCostKrw",
        "chatTurns",
        "company",
        "expiresAt",
        "firstSeenAt",
        "issuedAt",
        "keyId",
        "lastSeenAt",
        "remaining",
        "status",
        "topCited",
        "totalLimit",
        "used",
      ].sort(),
    );
  });
});

describe("링크의 기록 지우기", () => {
  it("chat-turn, 집계, 줄 상태를 지우고 방문 기록과 다른 링크의 기록은 남긴다", async () => {
    // 집계 읽기(countTally)는 접두사로 세서 이 키를 A 의 사용으로 센다. 그래서 요약 테스트에는 넣지 않고 여기서만 둔다
    await env.COUNTERS.put(`turn:${A_COLON}:${crypto.randomUUID()}`, "1");
    const before = await env.KEYS.get<Record<string, unknown>>(A, "json");
    const res = await call(`/invites/${A}/records`, { method: "DELETE" }, ownerCookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      keyId: A,
      revoked: true,
      removed: { chatTurns: 2, tallies: 3, gate: "reset" },
    });

    // 지운 것
    expect(await turnKeys(A)).toHaveLength(0);
    expect(await tallyKeys(A)).toHaveLength(0);
    expect(await gate(A).used()).toBe(0);

    // 남긴 것: 이 링크의 방문 기록(초대 레코드)과 동의, 다른 링크, 겹치는 접두사의 키, 전역 합계, 답하지 못한 질문
    const after = await env.KEYS.get<Record<string, unknown>>(A, "json");
    expect(after).toEqual({ ...before, revoked: true });
    expect(after?.firstSeenAt).toBe("2026-12-01T01:00:00.000Z");
    expect(after?.lastSeenAt).toBe("2026-12-02T02:00:00.000Z");
    expect(await env.KEYS.get(B, "json")).toEqual(reviewer(B, { company: "다른회사" }));
    expect(await turnKeys(B)).toHaveLength(1);
    expect(await tallyKeys(B)).toHaveLength(2);
    expect(await gate(B).used()).toBe(1);
    expect((await env.DRILLS.list({ prefix: `chat-turn:${A_COLON}:` })).keys).toHaveLength(1);
    expect((await env.COUNTERS.list({ prefix: `turn:${A_COLON}:` })).keys).toHaveLength(1);
    expect((await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) })).keys).toHaveLength(1);
    expect((await env.DRILLS.list({ prefix: "unanswered:" })).keys).toHaveLength(1);
  });

  it("회수한 레코드에는 만료 + 90일 기한이 걸린다(ops.md)", async () => {
    await call(`/invites/${A}/records`, { method: "DELETE" }, ownerCookie);
    const { keys } = await env.KEYS.list({ prefix: A });
    const entry = keys.find((k: { name: string }) => k.name === A) as { expiration?: number } | undefined;
    expect(entry?.expiration).toBe(Math.floor((Date.parse(FUTURE) + 90 * 86400_000) / 1000));
  });

  it("지운 뒤 그 링크로는 질문할 수 없다(회수되어 집계가 0 이어도 한도를 새로 받지 않는다)", async () => {
    await call(`/invites/${A}/records`, { method: "DELETE" }, ownerCookie);
    await env.CORPUS.put("public:bundle", JSON.stringify(BUNDLE));
    const res = await SELF.fetch("https://example.com/api/chat/ask", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor(A) },
      body: JSON.stringify({ question: "다시 물어봅니다", history: [] }),
    });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { details: { reason: string } }).details.reason).toBe("revoked");
  });

  it("인코딩한 id 도 같은 링크를 가리킨다", async () => {
    const res = await call(`/invites/${encodeURIComponent(A)}/records`, { method: "DELETE" }, ownerCookie);
    expect(res.status).toBe(200);
    expect(await turnKeys(A)).toHaveLength(0);
  });

  it("owner 키와 형식이 틀린 id 는 400, 없는 초대는 404 다", async () => {
    expect((await call(`/invites/${OWNER}/records`, { method: "DELETE" }, ownerCookie)).status).toBe(400);
    expect((await call(`/invites/${OWNER}`, { method: "DELETE" }, ownerCookie)).status).toBe(400);
    expect((await call(`/invites/${A_COLON}/records`, { method: "DELETE" }, ownerCookie)).status).toBe(400);
    const missing = await call("/invites/invite:ops-none/records", { method: "DELETE" }, ownerCookie);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toBe("INVITE_NOT_FOUND");
    expect(await env.KEYS.get(OWNER)).not.toBeNull();
  });
});

describe("삭제 요청(처리방침 6번): 초대 레코드까지 지우기", () => {
  it("이용 기록과 초대 레코드를 지우고 다른 링크는 남긴다. 그 링크의 쿠키는 401 이 된다", async () => {
    const res = await call(`/invites/${A}`, { method: "DELETE" }, ownerCookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ keyId: A, recordRemoved: true, removed: { chatTurns: 2, tallies: 3 } });
    expect(await env.KEYS.get(A)).toBeNull();
    expect(await turnKeys(A)).toHaveLength(0);
    expect(await env.KEYS.get(B)).not.toBeNull();
    expect(await turnKeys(B)).toHaveLength(1);

    const status = await SELF.fetch("https://example.com/api/chat/status", { headers: { cookie: await cookieFor(A) } });
    expect([401, 403]).toContain(status.status);
    const ask = await SELF.fetch("https://example.com/api/chat/ask", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await cookieFor(A) },
      body: JSON.stringify({ question: "다시", history: [] }),
    });
    expect(ask.status).toBe(401);
  });
});
