import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ANONYMOUS_NOTICE,
  BUDGET_NOTICE,
  DISABLED_NOTICE,
  EXHAUSTED_NOTICE,
  EXPIRED_NOTICE,
  REVOKED_NOTICE,
  STREAM_CUT_NOTICE,
  TOO_LONG_NOTICE,
  answerPlainText,
  askChat,
  decideBeforeAsk,
  fetchChatStatus,
  parseChatAnswer,
  problemFromResponse,
  problemMessage,
  questionProblem,
  sendChatConsent,
  type ChatStatus,
} from "./chatApi";
import { ANSWER, sseResponse } from "./__fixtures__/chat";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const REVIEWER: ChatStatus = {
  role: "reviewer",
  consent: { transfer: true, records: true },
  revoked: false,
  expired: false,
  canAsk: true,
  turnsRemaining: 7,
};

describe("status 와 동의", () => {
  it("익명(401)과 꺼짐(enabled:false, 404)을 가른다", async () => {
    expect(await fetchChatStatus(async () => json(401, { error: "INVALID_KEY" }))).toEqual({
      ok: false,
      problem: { kind: "anonymous" },
    });
    expect(await fetchChatStatus(async () => json(200, { enabled: false }))).toEqual({
      ok: false,
      problem: { kind: "disabled" },
    });
    expect(await sendChatConsent(async () => new Response("", { status: 404 }), ["transfer", "records"])).toEqual({
      ok: false,
      problem: { kind: "disabled" },
    });
  });

  it("켜져 있으면 status 를 읽고, 모양이 틀리면 실패로 본다", async () => {
    expect(await fetchChatStatus(async () => json(200, { enabled: true, ...REVIEWER }))).toEqual({ ok: true, status: REVIEWER });
    const bad = await fetchChatStatus(async () => json(200, { enabled: true, role: "reviewer", canAsk: "yes" }));
    expect(bad.ok).toBe(false);
  });

  it("동의는 두 항목을 따로 보낸다", async () => {
    const fetchFn = vi.fn(async () => json(200, REVIEWER));
    await sendChatConsent(fetchFn, ["transfer", "records"]);
    await sendChatConsent(fetchFn, ["records"]);
    const bodies = fetchFn.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)));
    expect(bodies).toEqual([
      { transfer: true, records: true },
      { transfer: false, records: true },
    ]);
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe("/api/chat/consent");
  });
});

describe("질문 전 판정", () => {
  it("동의하지 않았으면 동의 판이다. 한 항목만 했어도 그렇다", () => {
    for (const consent of [
      { transfer: false, records: false },
      { transfer: true, records: false },
      { transfer: false, records: true },
    ]) {
      expect(decideBeforeAsk({ ok: true, status: { ...REVIEWER, consent, canAsk: false } })).toEqual({ type: "consent" });
    }
  });

  it("회수와 만료는 동의보다 먼저 본다. 동의하지 않은 회수 초대에 동의 판을 띄우지 않는다", () => {
    const none = { transfer: false, records: false };
    expect(decideBeforeAsk({ ok: true, status: { ...REVIEWER, consent: none, revoked: true, canAsk: false } })).toEqual({
      type: "blocked",
      problem: { kind: "revoked" },
    });
    expect(decideBeforeAsk({ ok: true, status: { ...REVIEWER, consent: none, expired: true, canAsk: false } })).toEqual({
      type: "blocked",
      problem: { kind: "expired" },
    });
  });

  it("동의했는데 물을 수 없으면 회수, 남은 질문이 0이면 소진이다", () => {
    expect(decideBeforeAsk({ ok: true, status: { ...REVIEWER, canAsk: false } })).toEqual({
      type: "blocked",
      problem: { kind: "revoked" },
    });
    expect(decideBeforeAsk({ ok: true, status: { ...REVIEWER, turnsRemaining: 0 } })).toEqual({
      type: "blocked",
      problem: { kind: "exhausted" },
    });
  });

  it("owner 와 동의한 초대받은 사람만 보낸다", () => {
    expect(decideBeforeAsk({ ok: true, status: REVIEWER })).toEqual({ type: "ask" });
    expect(
      decideBeforeAsk({
        ok: true,
        status: { role: "owner", consent: { transfer: true, records: true }, revoked: false, expired: false, canAsk: true, turnsRemaining: null },
      }),
    ).toEqual({ type: "ask" });
    expect(decideBeforeAsk({ ok: false, problem: { kind: "anonymous" } })).toEqual({
      type: "blocked",
      problem: { kind: "anonymous" },
    });
  });

  it("빈 질문과 500자를 넘는 질문은 화면에서 막는다", () => {
    expect(questionProblem("   ")?.kind).toBe("invalid");
    expect(questionProblem("가".repeat(501))).toEqual({ kind: "invalid", message: TOO_LONG_NOTICE });
    expect(questionProblem("가".repeat(500))).toBeNull();
  });
});

describe("오류 응답의 분류", () => {
  it("코드마다 안내가 다르다", async () => {
    const cases: [Response, string][] = [
      [json(401, { error: "INVALID_KEY", message: "인증 토큰이 없습니다" }), ANONYMOUS_NOTICE],
      [new Response("Not Found", { status: 404 }), DISABLED_NOTICE],
      [json(429, { error: "RATE_LIMITED", message: "회수된 초대 링크입니다", details: { reason: "revoked" } }), REVOKED_NOTICE],
      [json(429, { error: "RATE_LIMITED", message: "만료", details: { reason: "expired" } }), EXPIRED_NOTICE],
      [json(429, { error: "RATE_LIMITED", message: "다 씀", details: { reason: "exhausted" } }), EXHAUSTED_NOTICE],
      [json(503, { error: "BUDGET_EXCEEDED", message: "" }), BUDGET_NOTICE],
      [json(429, { error: "CHAT_BUSY", message: "앞의 질문에 답하는 중입니다" }), "앞의 질문에 답하는 중입니다"],
      [json(429, { error: "TOO_SOON", message: "질문은 5초에 한 번 보낼 수 있습니다" }), "질문은 5초에 한 번 보낼 수 있습니다"],
      [json(503, { error: "CHAT_UNAVAILABLE", message: "답에 쓸 공개 자료가 아직 없습니다" }), "답에 쓸 공개 자료가 아직 없습니다"],
    ];
    for (const [res, message] of cases) {
      expect(problemMessage(await problemFromResponse(res)), String(res.status)).toBe(message);
    }
    expect(await problemFromResponse(json(403, { error: "CONSENT_REQUIRED", message: "x" }))).toEqual({ kind: "consent" });
    expect(await problemFromResponse(json(403, { error: "INVITE_REVOKED", message: "x" }))).toEqual({ kind: "revoked" });
    expect(await problemFromResponse(json(403, { error: "INVITE_EXPIRED", message: "x" }))).toEqual({ kind: "expired" });
  });
});

describe("askChat 의 SSE", () => {
  it("text 를 흘려 주고, answer 로 끝내며 남은 질문 수를 돌려준다", async () => {
    const chunks: string[] = [];
    const fetchFn = vi.fn(async () =>
      sseResponse(
        [
          { type: "text", text: "배포는 " },
          { type: "text", text: "로컬에서" },
          { type: "answer", answer: ANSWER, turnsRemaining: 6 },
        ],
        { headers: { "x-turns-remaining": "6" }, chunkSplit: true },
      ),
    );
    const out = await askChat({ fetchFn, question: "배포는?", history: [{ question: "q", answer: "a" }], onText: (c) => chunks.push(c) });
    expect(chunks.join("")).toBe("배포는 로컬에서");
    expect(out).toEqual({ ok: true, answer: ANSWER, turnsRemaining: 6 });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/chat/ask");
    expect(JSON.parse(String(init.body))).toEqual({ question: "배포는?", history: [{ question: "q", answer: "a" }] });
  });

  it("error 프레임이나 answer 없는 끝은 실패다(흘린 글자는 화면이 버린다)", async () => {
    const failed = await askChat({
      fetchFn: async () => sseResponse([{ type: "text", text: "반쯤" }, { type: "error", message: "답을 만들지 못했습니다. 질문 수는 차감되지 않았습니다" }]),
      question: "q",
      history: [],
      onText: () => undefined,
    });
    expect(failed).toEqual({ ok: false, problem: { kind: "failed", message: "답을 만들지 못했습니다. 질문 수는 차감되지 않았습니다" } });

    const cut = await askChat({ fetchFn: async () => sseResponse([{ type: "text", text: "반쯤" }]), question: "q", history: [], onText: () => undefined });
    expect(cut).toEqual({ ok: false, problem: { kind: "failed", message: STREAM_CUT_NOTICE } });
  });

  it("스트림 전의 거절은 HTTP 상태로 온다", async () => {
    const out = await askChat({
      fetchFn: async () => json(503, { error: "BUDGET_EXCEEDED", message: "이번 달 채팅 예산을 다 썼습니다" }),
      question: "q",
      history: [],
      onText: () => undefined,
    });
    expect(out).toEqual({ ok: false, problem: { kind: "budget", message: "이번 달 채팅 예산을 다 썼습니다" } });
  });
});

describe("답의 검사", () => {
  it("판이 다르면 버리고, 모르는 부품은 뺀다", () => {
    expect(parseChatAnswer({ ...ANSWER, v: 2 })).toBeNull();
    const parsed = parseChatAnswer({ ...ANSWER, parts: [...ANSWER.parts, { kind: "script", src: "x" }] });
    expect(parsed?.parts.map((p) => p.kind)).toEqual(["text", "sources"]);
  });

  it("모양이 틀린 부품은 버린다(채팅바가 죽지 않게)", () => {
    const parsed = parseChatAnswer({
      v: 1,
      answered: true,
      parts: [
        { kind: "text", blocks: "글자" },
        { kind: "text", blocks: [[{ t: "text", v: 1 }]] },
        { kind: "reportCard", items: null },
        { kind: "sources", sources: [{ n: 1 }] },
        { kind: "suggestions", items: [{ id: 1 }] },
        { kind: "notice", text: "남는 부품" },
      ],
    });
    expect(parsed?.parts).toEqual([{ kind: "notice", text: "남는 부품" }]);
  });

  it("지난 대화로 보낼 글자는 글 부품의 글자만 잇는다", () => {
    expect(answerPlainText(parseChatAnswer(ANSWER)!)).toBe("배포는 로컬에서 명시적으로 합니다.");
  });
});

it("서버를 부르는 곳은 이 파일 하나이고, 부르는 주소는 /api/chat/ 세 경로뿐이다", () => {
  const text = readFileSync(join(process.cwd(), "src/lib/chatApi.ts"), "utf8");
  const fetched = [...text.matchAll(/fetchFn\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]).sort();
  expect(fetched).toEqual(["/api/chat/ask", "/api/chat/consent", "/api/chat/status"]);
});
