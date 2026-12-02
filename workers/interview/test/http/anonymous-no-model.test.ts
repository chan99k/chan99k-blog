import { SELF, fetchMock } from "cloudflare:test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * 익명 방문자는 모델을 부르지 않는다(ADR-036, ADR-045 의 전제).
 *
 * `/` 가 포트폴리오가 되고 채팅바가 생기면서(C9K-427) 익명 방문자가 닿는 화면이 늘었다.
 * 화면이 무엇을 부르든, 쿠키 없는 요청이 워커의 어느 경로로 와도 모델 호출이 0 이어야 한다.
 * 모델 주소로 나가는 요청을 가로채 세고, 끝에서 0 인지 본다. 가로채지 않은 다른 외부 요청은
 * disableNetConnect 가 막아 던지므로, 그 경우에는 응답이 5xx 가 되어 아래 단언에 걸린다.
 */
let modelCalls = 0;

beforeAll(() => {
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
];

describe("익명 요청은 모델을 부르지 않는다", () => {
  it.each(REQUESTS)("$name ($path)", async ({ path, init }) => {
    const res = await SELF.fetch(`https://example.com${path}`, { redirect: "manual", ...init });
    await res.text();
    expect(res.status).toBeLessThan(500);
    // 스트림으로 답하는 경로가 익명에게 열려 있지 않다
    expect(res.headers.get("content-type") ?? "").not.toContain("text/event-stream");
  });

  it("위의 요청을 모두 보낸 뒤에도 모델 호출은 0 이다", () => {
    expect(modelCalls).toBe(0);
  });
});
