import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { sign } from "../../src/infrastructure/crypto/token";
import { budgetPrefix } from "../../src/infrastructure/kv/KvBudgetLedger";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";
import { listMetaOf } from "../../src/infrastructure/kv/KvSessionRecordStore";
import { createApp, guardThrownValues } from "../../src/interfaces/http/app";
import { containerFor } from "../../src/interfaces/http/container";

const ME = "owner:history@example.com";
const OTHER = "owner:history-other@example.com";
const REVIEWER = "rev:history";
const BASE = "https://example.com/api/admin/interview";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const REPORT =
  "<report><summary>총평입니다</summary><strengths>강점입니다</strengths><weaknesses>약점입니다</weaknesses><next>다음 연습입니다</next></report>";

let cookie: string;
let otherCookie: string;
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
  await env.KEYS.put(ME, JSON.stringify({ role: "owner", key: ME, tier: "sonnet" }));
  await env.KEYS.put(OTHER, JSON.stringify({ role: "owner", key: OTHER, tier: "sonnet" }));
  await env.KEYS.put(
    REVIEWER,
    JSON.stringify({
      role: "reviewer",
      key: REVIEWER,
      tier: "sonnet",
      company: "테스트회사",
      totalLimit: 15,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      issuedAt: new Date().toISOString(),
    }),
  );
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  cookie = `trial_token=${await sign(ME, env.TOKEN_SIGNING_SECRET)}`;
  otherCookie = `trial_token=${await sign(OTHER, env.TOKEN_SIGNING_SECRET)}`;
  reviewerCookie = `trial_token=${await sign(REVIEWER, env.TOKEN_SIGNING_SECRET)}`;
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(async () => {
  const { keys } = await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) });
  await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
});

/** 면접을 열고 한 번 답해 리포트로 끝낸다. finish 프레임을 돌려준다 */
async function finishInterview(as: string, lastWords: string, questionId = "java-gc-pause") {
  const created = await SELF.fetch(`${BASE}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: as },
    body: JSON.stringify({ questionId }),
  });
  const { sessionId } = (await created.json()) as { sessionId: string };
  mockClaude(`${lastWords} ${REPORT}`);
  const res = await SELF.fetch(`${BASE}/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: as },
    body: JSON.stringify({ content: "제 답변은 메타스페이스입니다" }),
  });
  expect(res.status).toBe(200);
  const text = await res.text();
  const finishLine = text.split("\n\n").find((f) => f.includes('"type":"finish"'));
  const finish = JSON.parse((finishLine ?? "").replace(/^data: /, "")) as Record<string, unknown>;
  return { sessionId, finish, text };
}

const ROUTES: [string, string][] = [
  ["GET", "/history"],
  ["GET", "/history/drills"],
  ["GET", `/history/${UNKNOWN_ID}`],
  ["DELETE", `/history/${UNKNOWN_ID}`],
];

describe("기록 API 의 인증 게이팅 (ADR-036, ADR-045 결정 1)", () => {
  it.each(ROUTES)("%s %s 는 쿠키가 없으면 401 이다", async (method, path) => {
    const res = await SELF.fetch(`${BASE}${path}`, { method });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toBe("INVALID_KEY");
  });

  it.each(ROUTES)("%s %s 는 위조한 토큰이면 401 이다", async (method, path) => {
    const forged = `trial_token=${await sign(ME, "wrong-secret")}`;
    const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { cookie: forged } });
    expect(res.status).toBe(401);
  });

  it.each(ROUTES)("%s %s 는 만료된 토큰이면 401 이다", async (method, path) => {
    const expired = `trial_token=${await sign(ME, env.TOKEN_SIGNING_SECRET, -60)}`;
    const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { cookie: expired } });
    expect(res.status).toBe(401);
  });

  it.each(ROUTES)("%s %s 는 초대 링크의 쿠키로는 403 이다", async (method, path) => {
    const res = await SELF.fetch(`${BASE}${path}`, { method, headers: { cookie: reviewerCookie } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toBe("ACCESS_FORBIDDEN");
  });

  it("KEYS 에 레코드가 없는 키의 토큰으로는 403 이다. 키 이름이 owner: 로 시작해도 같다", async () => {
    const ghost = `trial_token=${await sign("owner:ghost@example.com", env.TOKEN_SIGNING_SECRET)}`;
    const res = await SELF.fetch(`${BASE}/history`, { headers: { cookie: ghost } });
    expect(res.status).toBe(403);
  });

  it("초대 링크의 쿠키로 지우기를 불러도 소유자의 기록은 그대로다", async () => {
    const { sessionId } = await finishInterview(cookie, "수고하셨습니다");
    const res = await SELF.fetch(`${BASE}/history/${sessionId}`, {
      method: "DELETE",
      headers: { cookie: reviewerCookie },
    });
    expect(res.status).toBe(403);
    const detail = await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie } });
    expect(((await detail.json()) as { messages: unknown[] | null }).messages).toHaveLength(3);
  });

  it("예전 경로(/api/interview/history)는 없다", async () => {
    const res = await SELF.fetch("https://example.com/api/interview/history", { headers: { cookie } });
    expect(res.status).toBe(404);
  });
});

describe("면접을 끝내면 기록에서 다시 읽을 수 있다", () => {
  it("finish 프레임에 recorded 가 실리고, 목록과 상세에 대화와 리포트가 나온다", async () => {
    const { sessionId, finish, text } = await finishInterview(cookie, "마무리 피드백입니다");
    expect(finish.ended).toBe(true);
    expect(finish.recorded).toBe(true);
    // 세션(주체의 주소 포함)이 finish 프레임에 섞여 나가지 않는다
    expect(text).not.toContain(ME);
    expect(Object.keys(finish).sort()).toEqual(["ended", "finishReason", "recorded", "report", "type"]);

    const list = await SELF.fetch(`${BASE}/history`, { headers: { cookie } });
    expect(list.status).toBe(200);
    const listed = (await list.json()) as {
      sessions: { sessionId: string; topic: string; turnCount: number; hasReport: boolean; question: string }[];
      stats: { total: number; weekly: unknown[]; topics: { topic: string; count: number }[] };
    };
    const mine = listed.sessions.find((s) => s.sessionId === sessionId);
    expect(mine).toMatchObject({ topic: "java", turnCount: 1, hasReport: true });
    expect(mine?.question).toContain("Full GC");
    expect(listed.stats.total).toBe(listed.sessions.length);
    expect(listed.stats.weekly).toHaveLength(12);
    expect(listed.stats.topics.find((t) => t.topic === "java")?.count).toBeGreaterThanOrEqual(1);

    const detail = await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const raw = await detail.text();
    // 저장소의 키와 주체의 주소는 응답에 없다
    expect(raw).not.toContain(ME);
    expect(raw).not.toContain("transcript:");
    const body = JSON.parse(raw) as {
      messages: { role: string; content: string }[];
      report: { summary: string; strengths: string; weaknesses: string; next: string; question: string };
      candidates: unknown[] | null;
    };
    expect(body.messages.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
    expect(body.messages[1].content).toBe("제 답변은 메타스페이스입니다");
    expect(body.messages[2].content).toBe("마무리 피드백입니다");
    expect(body.report).toMatchObject({
      summary: "총평입니다",
      strengths: "강점입니다",
      weaknesses: "약점입니다",
      next: "다음 연습입니다",
    });
    expect(body.report.question).toContain("Full GC");
    // 후보는 소유자가 승인 화면에서 뽑아야 생긴다(조각 7b). 뽑기 전에는 null 이다
    expect(body.candidates).toBeNull();
  });

  it("끝나지 않은 면접은 목록에 없다", async () => {
    const created = await SELF.fetch(`${BASE}/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ questionId: "tx-requires-new" }),
    });
    const { sessionId } = (await created.json()) as { sessionId: string };
    mockClaude("꼬리질문입니다");
    const res = await SELF.fetch(`${BASE}/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "답" }),
    });
    expect(await res.text()).toContain('"recorded":false');
    const detail = await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie } });
    expect(detail.status).toBe(404);
    expect(((await detail.json()) as { error: string }).error).toBe("RECORD_NOT_FOUND");
  });

  it("다른 소유자의 세션은 읽지도 지우지도 못한다", async () => {
    const { sessionId } = await finishInterview(cookie, "내 면접");
    const read = await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie: otherCookie } });
    expect(read.status).toBe(404);
    const del = await SELF.fetch(`${BASE}/history/${sessionId}`, { method: "DELETE", headers: { cookie: otherCookie } });
    expect(del.status).toBe(404);
    const list = await SELF.fetch(`${BASE}/history`, { headers: { cookie: otherCookie } });
    const { sessions } = (await list.json()) as { sessions: { sessionId: string }[] };
    expect(sessions.find((s) => s.sessionId === sessionId)).toBeUndefined();
    const still = await SELF.fetch(`${BASE}/history/${sessionId}`, { headers: { cookie } });
    expect(((await still.json()) as { messages: unknown[] }).messages).toHaveLength(3);
  });

  it.each(["not-a-uuid", "..%2F..%2Fx", "transcript:owner:x:1"])(
    "세션 id 모양이 아닌 %j 는 400 이고 저장소를 읽지 않는다",
    async (id) => {
      for (const method of ["GET", "DELETE"]) {
        const res = await SELF.fetch(`${BASE}/history/${id}`, { method, headers: { cookie } });
        expect(res.status).toBe(400);
        expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
      }
    },
  );
});

describe("지우기", () => {
  it("그 세션의 원문과 리포트가 KV 에서 사라지고 다른 세션은 그대로다", async () => {
    const a = await finishInterview(cookie, "첫째 면접");
    const b = await finishInterview(cookie, "둘째 면접");
    const others = await finishInterview(otherCookie, "남의 면접");

    const res = await SELF.fetch(`${BASE}/history/${a.sessionId}`, { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(200);
    const { session } = (await res.json()) as { session: { hasTranscript: boolean; hasReport: boolean; deletedAt: string | null } };
    expect(session.hasTranscript).toBe(false);
    expect(session.hasReport).toBe(false);
    expect(session.deletedAt).not.toBeNull();

    // KV 를 직접 본다
    expect(await env.DRILLS.get(`transcript:${ME}:${a.sessionId}`)).toBeNull();
    expect(await env.DRILLS.get(`report:${ME}:${a.sessionId}`)).toBeNull();
    expect(await env.SESSIONS.get(`sess:${a.sessionId}`)).toBeNull();
    expect(await env.DRILLS.get(`session:${ME}:${a.sessionId}`)).not.toBeNull();

    expect(await env.DRILLS.get(`transcript:${ME}:${b.sessionId}`)).toContain("둘째 면접");
    expect(await env.DRILLS.get(`report:${ME}:${b.sessionId}`)).toContain("총평입니다");
    expect(await env.SESSIONS.get(`sess:${b.sessionId}`)).not.toBeNull();
    expect(await env.DRILLS.get(`transcript:${OTHER}:${others.sessionId}`)).toContain("남의 면접");

    const detail = await SELF.fetch(`${BASE}/history/${a.sessionId}`, { headers: { cookie } });
    const body = (await detail.json()) as { messages: unknown; report: unknown };
    expect(body.messages).toBeNull();
    expect(body.report).toBeNull();

    // 다시 눌러도 성공한다
    const again = await SELF.fetch(`${BASE}/history/${a.sessionId}`, { method: "DELETE", headers: { cookie } });
    expect(again.status).toBe(200);
  });

  it("없는 세션은 404 다", async () => {
    const res = await SELF.fetch(`${BASE}/history/${UNKNOWN_ID}`, { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(404);
  });

  it("오늘의 질문 기록은 건드리지 않는다", async () => {
    const drills = kvDrillStore(env.DRILLS);
    await drills.saveStuck({
      schemaVersion: 1,
      id: "id",
      keyId: ME,
      date: "2026-09-23",
      postSlug: "post-a",
      turn: 2,
      question: "이전 질문",
      answer: "이전 답",
      selfReport: "answered",
      modelVerdict: "sufficient",
      modelReason: "근거",
      createdAt: "2026-09-23T00:00:00Z",
    });
    const { sessionId } = await finishInterview(cookie, "지울 면접");
    await SELF.fetch(`${BASE}/history/${sessionId}`, { method: "DELETE", headers: { cookie } });
    expect(await drills.listAllStuck(ME)).toHaveLength(1);
  });
});

describe("오늘의 질문 기록", () => {
  it("막힘 기록을 날짜별로 묶어 돌려주고, 다른 소유자에게는 보이지 않는다", async () => {
    const drills = kvDrillStore(env.DRILLS);
    const base = {
      schemaVersion: 1 as const,
      id: "id",
      keyId: ME,
      postSlug: "post-b",
      question: "q",
      selfReport: null,
      modelVerdict: null,
      modelReason: null,
      createdAt: "x",
    };
    await drills.saveStuck({ ...base, date: "2026-10-05", turn: 3, answer: "셋째 턴" });
    await drills.saveStuck({ ...base, date: "2026-10-05", turn: 2, answer: "둘째 턴" });

    const res = await SELF.fetch(`${BASE}/history/drills`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain(ME);
    const { records } = JSON.parse(raw) as { records: { date: string; postSlug: string; turns: { answer: string }[] }[] };
    const day = records.find((r) => r.date === "2026-10-05");
    expect(day?.postSlug).toBe("post-b");
    expect(day?.turns.map((t) => t.answer)).toEqual(["둘째 턴", "셋째 턴"]);

    const theirs = await SELF.fetch(`${BASE}/history/drills`, { headers: { cookie: otherCookie } });
    expect(((await theirs.json()) as { records: unknown[] }).records).toEqual([]);
  });
});

describe("기록이 실패한 면접", () => {
  it("턴은 끝나고 recorded:false 가 나가며, 라우트가 단계와 종류만 로그에 남긴다", async () => {
    // 기록 저장만 실패하는 저장소를 꽂은 앱. 나머지 어댑터는 워커의 것 그대로다
    const app = createApp({
      resolve: (e) => {
        const container = containerFor(e);
        return {
          ...container,
          records: {
            ...container.records,
            saveRecord: async () => {
              throw new TypeError(`put failed for session:${ME}:x\n제 답변은 메타스페이스입니다`);
            },
          },
        };
      },
      fallback: (c) => c.notFound(),
    });
    const call = (path: string, body: unknown) =>
      app.request(`${BASE}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      }, env);

    const created = await call("/sessions", { questionId: "java-gc-pause" });
    const { sessionId } = (await created.json()) as { sessionId: string };
    mockClaude(`마무리 ${REPORT}`);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let text: string;
    try {
      const res = await call(`/sessions/${sessionId}/messages`, { content: "제 답변은 메타스페이스입니다" });
      expect(res.status).toBe(200);
      text = await res.text();
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[history] record failed stage=record kind=TypeError"]);
    } finally {
      spy.mockRestore();
    }
    expect(text).toContain('"ended":true');
    expect(text).toContain('"recorded":false');
    expect(text).toContain("총평입니다");
    // 실패한 세션의 원문과 리포트는 남지 않는다
    expect(await env.DRILLS.get(`transcript:${ME}:${sessionId}`)).toBeNull();
    expect(await env.DRILLS.get(`report:${ME}:${sessionId}`)).toBeNull();
  });
});

describe("손상된 기록이 지나는 길에 로그가 남는다", () => {
  it("목록: 손상된 기록은 세션 id 만 unreadable 로 알리고, 내용은 싣지 않는다", async () => {
    const owner = "owner:history-skipped@example.com";
    await env.KEYS.put(owner, JSON.stringify({ role: "owner", key: owner, tier: "sonnet" }));
    const as = `trial_token=${await sign(owner, env.TOKEN_SIGNING_SECRET)}`;
    const broken = "11111111-1111-4111-8111-111111111111";
    await env.DRILLS.put(`session:${owner}:${broken}`, "{깨진 값");

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let raw: string;
    try {
      const res = await SELF.fetch(`${BASE}/history`, { headers: { cookie: as } });
      expect(res.status).toBe(200);
      raw = await res.text();
    } finally {
      spy.mockRestore();
    }
    // SELF 는 다른 격리에서 돌아 console 을 엿볼 수 없다. 응답만 본다. 로그 줄 자체는
    // test/interfaces/record-log.test.ts 와 아래의 createApp 테스트가 본다
    const body = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["sessions", "stats", "unreadable"]);
    expect(body.sessions).toEqual([]);
    expect(body.unreadable).toEqual([broken]);
    expect(raw).not.toContain(owner);
    expect(raw).not.toContain("깨진 값");

    // 화면은 그 id 로 지우기를 부른다. 깨진 기록 키까지 사라지고 목록에서도 빠진다
    const del = await SELF.fetch(`${BASE}/history/${broken}`, { method: "DELETE", headers: { cookie: as } });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ session: null });
    expect(await env.DRILLS.get(`session:${owner}:${broken}`)).toBeNull();
    const after = await SELF.fetch(`${BASE}/history`, { headers: { cookie: as } });
    expect(((await after.json()) as { unreadable: string[] }).unreadable).toEqual([]);
  });

  it("목록: 세션 id 모양이 아닌 키는 unreadable 에 싣지 않는다(지우기가 받지 않는 값이다)", async () => {
    const owner = "owner:history-badkey@example.com";
    await env.KEYS.put(owner, JSON.stringify({ role: "owner", key: owner, tier: "sonnet" }));
    const as = `trial_token=${await sign(owner, env.TOKEN_SIGNING_SECRET)}`;
    await env.DRILLS.put(`session:${owner}:<script>`, "null");
    const res = await SELF.fetch(`${BASE}/history`, { headers: { cookie: as } });
    expect(((await res.json()) as { unreadable: string[] }).unreadable).toEqual([]);
  });

  it("목록과 상세의 라우트가 로그 함수를 실제로 부른다", async () => {
    const owner = "owner:history-logged@example.com";
    await env.KEYS.put(owner, JSON.stringify({ role: "owner", key: owner, tier: "sonnet" }));
    const as = `trial_token=${await sign(owner, env.TOKEN_SIGNING_SECRET)}`;
    const app = createApp({ resolve: containerFor, fallback: (c) => c.notFound() });
    const get = (path: string) => app.request(`${BASE}${path}`, { headers: { cookie: as } }, env);

    const broken = "22222222-2222-4222-8222-222222222222";
    const partial = "33333333-3333-4333-8333-333333333333";
    await env.DRILLS.put(`session:${owner}:${broken}`, "{깨진 값");
    await containerFor(env).records.saveRecord({
      schemaVersion: 1,
      sessionId: partial,
      keyId: owner,
      questionId: null,
      question: "질문",
      topic: "java",
      startedAt: "2026-12-02T01:00:00.000Z",
      endedAt: "2026-12-02T01:20:00.000Z",
      turnCount: 1,
      hasTranscript: true,
      hasReport: true,
      deletedAt: null,
    });
    await env.DRILLS.put(`transcript:${owner}:${partial}`, JSON.stringify({ schemaVersion: 1, sessionId: partial, messages: "not-an-array" }));
    await env.DRILLS.put(`report:${owner}:${partial}`, "{깨진 값");

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const list = await get("/history");
      expect(((await list.json()) as { sessions: { sessionId: string }[] }).sessions.map((s) => s.sessionId)).toEqual([partial]);

      const detail = await get(`/history/${partial}`);
      expect(detail.status).toBe(200);
      const body = (await detail.json()) as { messages: unknown; report: unknown; unreadable: string[] };
      expect(body).toMatchObject({ messages: null, report: null, unreadable: ["transcript", "report"] });

      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual([
        `[history] list skipped count=1 reasons=unreadable:1 ids=${broken}`,
        `[history] unreadable session=${partial} sections=transcript,report`,
      ]);
      expect(lines.join("\n")).not.toContain(owner);
    } finally {
      spy.mockRestore();
    }

    // 읽지 못하는 구획이 있는 세션도 지울 수 있다
    const del = await app.request(`${BASE}/history/${partial}`, { method: "DELETE", headers: { cookie: as } }, env);
    expect(del.status).toBe(200);
    expect(await env.DRILLS.get(`transcript:${owner}:${partial}`)).toBeNull();
    expect(await env.DRILLS.get(`report:${owner}:${partial}`)).toBeNull();
  });
});

describe("처리되지 않은 오류의 로그", () => {
  it("오류의 종류와 경로의 모양만 남긴다. 문구에 든 키와 주소는 남지 않는다", async () => {
    const app = createApp({
      resolve: (e) => {
        const container = containerFor(e);
        return {
          ...container,
          records: {
            ...container.records,
            listSummaries: async () => {
              throw new Error(`KV LIST failed: 503 session:${ME}: ${ME.toUpperCase()}\n둘째 줄`);
            },
            findRecord: async () => {
              throw new TypeError(`KV GET failed for session:${ME}:x`);
            },
          },
        };
      },
      fallback: (c) => c.notFound(),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const list = await app.request(`${BASE}/history`, { headers: { cookie } }, env);
      expect(list.status).toBe(500);
      expect(await list.json()).toEqual({ error: "INTERNAL_ERROR", message: "서버 내부 오류" });
      const detail = await app.request(`${BASE}/history/${UNKNOWN_ID}`, { headers: { cookie } }, env);
      expect(detail.status).toBe(500);

      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual([
        "[unhandled] kind=Error method=GET route=/api/admin/interview/history stage=handler",
        "[unhandled] kind=TypeError method=GET route=/api/admin/interview/history/:sessionId stage=handler",
      ]);
      // 실제 세션 id 도 경로의 모양으로 바뀌어 남지 않는다
      expect(lines.join("\n")).not.toContain(UNKNOWN_ID);
      expect(lines.join("\n").toLowerCase()).not.toContain("history@example.com");
    } finally {
      spy.mockRestore();
    }
  });

  /** 한 요청을 보내고 남은 로그 줄을 돌려준다. 응답은 500 이어야 한다 */
  async function unhandledLines(app: ReturnType<typeof createApp>, url: string, as: string | null = cookie) {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await app.request(url, as ? { headers: { cookie: as } } : {}, env);
      expect(res.status).toBe(500);
      return spy.mock.calls.map((c) => c.map(String).join(" "));
    } finally {
      spy.mockRestore();
    }
  }

  it("전역 미들웨어에서 난 오류는 그 미들웨어가 등록된 모양을 남긴다", async () => {
    const app = createApp({
      resolve: () => {
        throw new Error(`KV failed ${ME}`);
      },
      fallback: (c) => c.notFound(),
    });
    const lines = await unhandledLines(app, `${BASE}/history/${UNKNOWN_ID}`);
    expect(lines).toEqual(["[unhandled] kind=Error method=GET route=/* stage=setup"]);
    expect(lines.join("\n")).not.toContain(UNKNOWN_ID);
  });

  it("인증 미들웨어에서 난 오류는 그 미들웨어가 등록된 모양을 남긴다", async () => {
    const app = createApp({
      resolve: (e) => ({
        ...containerFor(e),
        keys: {
          find: async () => {
            throw new TypeError(`KV GET failed ${ME}`);
          },
          save: async () => undefined,
        },
      }),
      fallback: (c) => c.notFound(),
    });
    const lines = await unhandledLines(app, `${BASE}/history/${UNKNOWN_ID}`);
    expect(lines).toEqual(["[unhandled] kind=TypeError method=GET route=/api/admin/interview/* stage=auth"]);
    expect(lines.join("\n")).not.toContain(UNKNOWN_ID);
  });

  it("Error 가 아닌 값을 던지면 Hono 는 onError 를 건너뛰고 다시 던진다. 엔트리가 받아 같은 형식으로 남긴다", async () => {
    const thrown = { key: `session:${ME}:${UNKNOWN_ID}` };
    const app = createApp({
      resolve: () => {
        throw thrown;
      },
      fallback: (c) => c.notFound(),
    });
    const url = `${BASE}/history/${UNKNOWN_ID}`;
    // Hono 만으로는 값이 그대로 빠져나가 런타임이 통째로 찍는다
    await expect(app.request(url, { headers: { cookie } }, env)).rejects.toBe(thrown);

    const fetch = guardThrownValues(app.fetch);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await fetch(new Request(url, { headers: { cookie } }), env, {
        waitUntil: () => undefined,
        passThroughOnException: () => undefined,
        props: {},
      } as unknown as ExecutionContext);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "INTERNAL_ERROR", message: "서버 내부 오류" });
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[unhandled] kind=other method=GET route=other stage=entry"]);
      expect(lines.join("\n")).not.toContain(UNKNOWN_ID);
    } finally {
      spy.mockRestore();
    }
  });

  it("ownerOnly 를 지난 뒤 핸들러에서 난 오류는 단계가 handler 다", async () => {
    let calls = 0;
    const app = createApp({
      resolve: (e) => {
        const container = containerFor(e);
        return {
          ...container,
          keys: {
            // 첫 읽기(ownerOnly)는 통과시키고 둘째 읽기(유스케이스의 owner 확인)에서 던진다
            find: async (key: string) => {
              calls += 1;
              if (calls > 1) throw new TypeError(`KV GET failed ${ME}`);
              return container.keys.find(key);
            },
            save: async () => undefined,
          },
        };
      },
      fallback: (c) => c.notFound(),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await app.request(
        `${BASE}/review/sessions/${UNKNOWN_ID}/classify`,
        { method: "POST", headers: { cookie } },
        env,
      );
      expect(res.status).toBe(500);
      expect(spy.mock.calls.map((c) => c.map(String).join(" "))).toEqual([
        "[unhandled] kind=TypeError method=POST route=/api/admin/interview/review/sessions/:sessionId/classify stage=handler",
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("fallback 에서 난 오류는 fallback 이 등록된 모양을 남긴다. 요청의 실제 경로는 남지 않는다", async () => {
    const app = createApp({
      resolve: containerFor,
      fallback: () => {
        throw new RangeError("assets failed");
      },
    });
    const lines = await unhandledLines(app, `https://example.com/posts/${UNKNOWN_ID}`, null);
    expect(lines).toEqual(["[unhandled] kind=RangeError method=GET route=/* stage=fallback"]);
  });
});

describe("손상된 기록의 지우기가 일부 실패할 때", () => {
  it("500 과 함께 남은 구획을 로그에 남긴다. 주체와 내용은 싣지 않는다", async () => {
    const owner = "owner:history-incomplete@example.com";
    await env.KEYS.put(owner, JSON.stringify({ role: "owner", key: owner, tier: "sonnet" }));
    const as = `trial_token=${await sign(owner, env.TOKEN_SIGNING_SECRET)}`;
    const broken = "44444444-4444-4444-8444-444444444444";
    await env.DRILLS.put(`session:${owner}:${broken}`, "{깨진 값");
    await env.DRILLS.put(`report:${owner}:${broken}`, "{}");
    const app = createApp({
      resolve: (e) => {
        const container = containerFor(e);
        return {
          ...container,
          records: {
            ...container.records,
            removeReport: async () => {
              throw new Error(`KV DELETE failed: report:${owner}:${broken}`);
            },
          },
        };
      },
      fallback: (c) => c.notFound(),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await app.request(`${BASE}/history/${broken}`, { method: "DELETE", headers: { cookie: as } }, env);
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe("DELETE_INCOMPLETE");
      expect(JSON.stringify(body)).not.toContain(owner);
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual([`[history] delete incomplete session=${broken} remaining=report,record`]);
    } finally {
      spy.mockRestore();
    }
    expect(await env.DRILLS.get(`session:${owner}:${broken}`)).not.toBeNull();
  });
});

describe("지우기에서 후보 문서를 한 번 더 지우다 실패할 때", () => {
  it("지우기는 성공으로 답하고, 실패의 종류를 로그 한 줄로 남긴다. 세션 id 와 주체는 싣지 않는다", async () => {
    const { sessionId } = await finishInterview(cookie, "후보 재삭제 실패");
    let removes = 0;
    const app = createApp({
      resolve: (e) => {
        const container = containerFor(e);
        return {
          ...container,
          candidates: {
            ...container.candidates,
            remove: async (of: { keyId: string; sessionId: string }) => {
              removes += 1;
              if (removes > 1) throw new TypeError(`KV DELETE failed candidates:${ME}:${sessionId}`);
              return container.candidates.remove(of);
            },
          },
        };
      },
      fallback: (c) => c.notFound(),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await app.request(`${BASE}/history/${sessionId}`, { method: "DELETE", headers: { cookie } }, env);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { session: { deletedAt: string | null } }).session.deletedAt).not.toBeNull();
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[history] delete candidates retry failed kind=TypeError"]);
      expect(lines.join("\n")).not.toContain(sessionId);
      expect(lines.join("\n").toLowerCase()).not.toContain("history@example.com");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("목록용 요약은 멀쩡하고 본문만 깨진 기록 (C9K-441)", () => {
  it("목록에는 보통 기록으로 나오고, 상세가 RECORD_UNREADABLE 로 알리며, 같은 지우기로 치울 수 있다", async () => {
    const owner = "owner:history-meta-ok@example.com";
    await env.KEYS.put(owner, JSON.stringify({ role: "owner", key: owner, tier: "sonnet" }));
    const as = `trial_token=${await sign(owner, env.TOKEN_SIGNING_SECRET)}`;
    const id = "55555555-5555-4555-8555-555555555555";
    const meta = listMetaOf({
      schemaVersion: 1,
      sessionId: id,
      keyId: owner,
      questionId: "java-gc-pause",
      question: "GC 로그에서 Full GC가 반복됩니다",
      topic: "java",
      startedAt: "2026-12-02T01:00:00.000Z",
      endedAt: "2026-12-02T01:20:00.000Z",
      turnCount: 3,
      hasTranscript: true,
      hasReport: true,
      deletedAt: null,
    });
    await env.DRILLS.put(`session:${owner}:${id}`, "{본문이 깨졌다", { metadata: meta });
    await env.DRILLS.put(`transcript:${owner}:${id}`, "{}");

    const list = await SELF.fetch(`${BASE}/history`, { headers: { cookie: as } });
    const listed = (await list.json()) as { sessions: { sessionId: string }[]; unreadable: string[] };
    // 요약만 읽으므로 목록은 손상을 모른다. 치울 길은 상세다
    expect(listed.sessions.map((s) => s.sessionId)).toEqual([id]);
    expect(listed.unreadable).toEqual([]);

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const detail = await SELF.fetch(`${BASE}/history/${id}`, { headers: { cookie: as } });
      expect(detail.status).toBe(500);
      expect(((await detail.json()) as { error: string }).error).toBe("RECORD_UNREADABLE");
      const lines = spy.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[history] record unreadable"]);
      expect(lines.join("\n")).not.toContain(id);
    } finally {
      spy.mockRestore();
    }

    const del = await SELF.fetch(`${BASE}/history/${id}`, { method: "DELETE", headers: { cookie: as } });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ session: null });
    expect(await env.DRILLS.get(`session:${owner}:${id}`)).toBeNull();
    expect(await env.DRILLS.get(`transcript:${owner}:${id}`)).toBeNull();
  });
});
