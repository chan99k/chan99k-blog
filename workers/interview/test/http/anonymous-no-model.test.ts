import { env, SELF, fetchMock } from "cloudflare:test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUNDLE } from "../fixtures/chat";

/**
 * 익명 방문자는 모델을 부르지 않는다(ADR-036, ADR-045 의 전제).
 *
 * `/` 가 포트폴리오가 되고 채팅바가 생기면서(C9K-427) 익명 방문자가 닿는 화면이 늘었다.
 * 화면이 무엇을 부르든, 쿠키 없는 요청이 워커의 어느 경로로 와도 모델 호출이 0 이어야 한다.
 * 모델 주소로 나가는 요청을 가로채 세고, 끝에서 0 인지 본다. 가로채지 않은 다른 외부 요청은
 * disableNetConnect 가 막아 던지므로, 그 경우에는 응답이 5xx 가 되어 아래 단언에 걸린다.
 *
 * 이 테스트는 인증이 사라졌을 때 실패해야 쓸모가 있다. 그러려면 인증 말고는 모델 호출을 막는
 * 것이 없어야 한다. 그래서 페르소나를 심어 두고(없으면 모델 직전에서 멈춘다), 세션을 만든 응답의
 * id 로 답변을 이어 보낸다(없는 세션 id 는 404 로 끝난다). 면접 경로의 authMiddleware 와
 * ownerOnly 를 떼어 내면 이 파일이 실패하는 것을 확인했다(2026-12-02): 세션이 201 로 만들어진다.
 * 그때도 답변은 한도 판정이 키 레코드를 찾지 못해 401 로 한 번 더 막혔고 모델 카운터는 0 이었다.
 * 그러니 이 파일이 잡는 것은 "인증이 빠졌다"이고, 모델 카운터는 그 뒤의 방어선까지 뚫렸을 때 오른다.
 */
let modelCalls = 0;

beforeAll(async () => {
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  // 채팅도 자료가 없으면 모델 직전에서 멈춘다. 인증 말고는 막는 것이 없게 공개 자료를 심는다
  await env.CORPUS.put("public:bundle", JSON.stringify(BUNDLE));
  fetchMock.activate();
  fetchMock.disableNetConnect();
  fetchMock
    .get("https://api.anthropic.com")
    .intercept({ path: () => true, method: () => true })
    .reply(() => {
      modelCalls += 1;
      return { statusCode: 500, data: "모델이 불렸다" };
    })
    .persist();
});

afterAll(() => {
  fetchMock.deactivate();
});

const json = { "content-type": "application/json" };

const REQUESTS: Array<{ name: string; path: string; init?: RequestInit }> = [
  { name: "첫 화면", path: "/" },
  { name: "없앤 소개 주소", path: "/about-me" },
  { name: "없앤 오늘의 질문 주소", path: "/today?d=2026-12-02" },
  { name: "없는 페이지", path: "/nope" },
  {
    name: "잘못된 초대 토큰 확인",
    path: "/api/invite/verify",
    init: { method: "POST", headers: json, body: JSON.stringify({ invite: "not-a-token" }) },
  },
  { name: "면접 접근 확인", path: "/api/admin/interview/access" },
  {
    name: "면접 세션 만들기",
    path: "/api/admin/interview/sessions",
    init: { method: "POST", headers: json, body: JSON.stringify({ mode: "standard" }) },
  },
  {
    name: "면접 답변 보내기",
    path: "/api/admin/interview/sessions/any/messages",
    init: { method: "POST", headers: json, body: JSON.stringify({ content: "자유롭게 물어봐도 되나요?" }) },
  },
  { name: "면접 기록 목록", path: "/api/admin/interview/history" },
  { name: "오늘의 질문 기록", path: "/api/admin/interview/history/drills" },
  { name: "면접 기록 상세", path: "/api/admin/interview/history/00000000-0000-4000-8000-000000000000" },
  {
    name: "면접 기록 지우기",
    path: "/api/admin/interview/history/00000000-0000-4000-8000-000000000000",
    init: { method: "DELETE" },
  },
  { name: "오늘의 질문 열기", path: "/api/admin/drill/open", init: { method: "POST" } },
  { name: "오늘의 질문 읽기", path: "/api/admin/drill/2026-12-02" },
  {
    name: "오늘의 질문 답변",
    path: "/api/admin/drill/2026-12-02/turn",
    init: { method: "POST", headers: json, body: JSON.stringify({ content: "답변" }) },
  },
  { name: "오늘의 질문 내보내기", path: "/api/admin/drill/export" },
  { name: "글 관리 목록", path: "/api/admin/posts" },
  { name: "없는 API", path: "/api/chat" },
  { name: "채팅 상태", path: "/api/chat/status" },
  {
    name: "채팅 동의",
    path: "/api/chat/consent",
    init: { method: "POST", headers: json, body: JSON.stringify({ transfer: true, records: true }) },
  },
  {
    name: "채팅 자유 질문",
    path: "/api/chat/ask",
    init: { method: "POST", headers: json, body: JSON.stringify({ question: "자유롭게 물어봐도 되나요?" }) },
  },
];

describe("익명 요청은 모델을 부르지 않는다", () => {
  it.each(REQUESTS)("$name ($path)", async ({ path, init }) => {
    const res = await SELF.fetch(`https://example.com${path}`, { redirect: "manual", ...init });
    await res.text();
    expect(res.status).toBeLessThan(500);
    // 면접과 오늘의 질문의 API 는 쿠키 없이 401 이다. 500 미만만 보면 인증을 떼어 내 200 이
    // 되어도 통과한다
    if (
      path.startsWith("/api/admin/interview/") ||
      path.startsWith("/api/admin/drill/") ||
      path.startsWith("/api/chat/")
    ) {
      expect(res.status).toBe(401);
    }
    // 스트림으로 답하는 경로가 익명에게 열려 있지 않다
    expect(res.headers.get("content-type") ?? "").not.toContain("text/event-stream");
  });

  it("세션을 만들고 그 id 로 답변을 이어 보내도 막힌다", async () => {
    const created = await SELF.fetch("https://example.com/api/admin/interview/sessions", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ mode: "standard" }),
    });
    // 인증이 빠져 세션이 만들어졌다면 그 id 로, 아니면 아무 id 로 답변을 보낸다.
    // 단언은 두 요청을 모두 보낸 뒤에 한다. 먼저 단언하면 답변 요청이 나가지 않아
    // 아래의 모델 카운터 검사가 아무것도 보지 못한다
    const body = (await created.json().catch(() => ({}))) as { sessionId?: string };
    const answered = await SELF.fetch(
      `https://example.com/api/admin/interview/sessions/${body.sessionId ?? "any"}/messages`,
      { method: "POST", headers: json, body: JSON.stringify({ content: "자유롭게 물어봐도 되나요?" }) },
    );
    await answered.text();
    expect([created.status, answered.status]).toEqual([401, 401]);
  });

  it("위의 요청을 모두 보낸 뒤에도 모델 호출은 0 이다", () => {
    expect(modelCalls).toBe(0);
  });
});
