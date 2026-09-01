import { env, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { claudeInterviewerModel } from "../src/infrastructure/claude/ClaudeInterviewerModel";

// content_block_delta 텍스트 델타 2개 + 종료 이벤트로 구성된 SSE 픽스처
const SSE_FIXTURE =
  'event: content_block_delta\n' +
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"안녕"}}\n\n' +
  'event: content_block_delta\n' +
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"하세요"}}\n\n' +
  'event: message_stop\n' +
  'data: {"type":"message_stop"}\n\n';

const model = () => claudeInterviewerModel(env.ANTHROPIC_API_KEY);

async function collect(source: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const c of source) out.push(c);
  return out;
}

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect(); // 실 네트워크 호출 차단(CI 비용 방지)
});
afterEach(() => fetchMock.assertNoPendingInterceptors());

describe("claudeInterviewerModel", () => {
  it("content_block_delta 텍스트 델타를 청크로 방출한다", async () => {
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(200, SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });

    const source = await model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] });
    expect(await collect(source)).toEqual(["안녕", "하세요"]);
  });

  it("스트림 시작 전 non-2xx면 CLAUDE_API_ERROR(502)를 던진다", async () => {
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(401, '{"error":"unauthorized"}');

    await expect(
      model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toMatchObject({ code: "CLAUDE_API_ERROR", status: 502 });
  });

  /**
   * 403 forbidden은 Anthropic이 지원하지 않는 지역(HKG)에서 나갈 때 엣지가 자르는
   * 응답이다. 한 호출 안에서 egress colo는 다시 뽑히지 않으므로 재시도해도 같은
   * 곳으로 나간다. 인터셉터를 하나만 걸어 재요청이 없음을 고정한다.
   * 2026-08-31 프로덕션 실측: 재시도 27회가 전부 HKG였고 게이트웨이 429만 추가됐다.
   */
  it("403을 재시도하지 않고 즉시 502로 올린다", async () => {
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(403, '{"error":{"type":"forbidden","message":"Request not allowed"}}');

    await expect(
      model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toMatchObject({ code: "CLAUDE_API_ERROR", status: 502 });
  });

  it("성공 응답의 egress colo를 로그에 남긴다", async () => {
    // 어느 경유지가 통하는지가 이 문제의 유일한 관측값이다. 실패만 찍으면
    // placement 같은 대응이 실제로 먹었는지 확인할 방법이 없다.
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(200, SSE_FIXTURE, {
        headers: { "content-type": "text/event-stream", "cf-ray": "abc123-ICN" },
      });

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await collect(await model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] }));
      expect(String(log.mock.calls[0][0])).toContain("colo=ICN");
    } finally {
      log.mockRestore();
    }
  });

  it("baseUrl을 주면 그 오리진으로 나간다 (AI Gateway 경유)", async () => {
    // 기본 오리진(api.anthropic.com)에는 인터셉터를 걸지 않는다 —
    // 잘못 나가면 disableNetConnect가 걸어 테스트가 실패한다.
    fetchMock
      .get("https://gateway.ai.cloudflare.com")
      .intercept({ path: "/v1/acct/gw/anthropic/v1/messages", method: "POST" })
      .reply(200, SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });

    const m = claudeInterviewerModel(
      env.ANTHROPIC_API_KEY,
      "https://gateway.ai.cloudflare.com/v1/acct/gw/anthropic",
    );
    expect(await collect(await m.stream({ system: "S", messages: [{ role: "user", content: "hi" }] })))
      .toEqual(["안녕", "하세요"]);
  });

  it("baseUrl 끝의 슬래시를 흘려보내지 않는다", async () => {
    fetchMock
      .get("https://gateway.ai.cloudflare.com")
      .intercept({ path: "/v1/acct/gw/anthropic/v1/messages", method: "POST" })
      .reply(200, SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });

    const m = claudeInterviewerModel(
      env.ANTHROPIC_API_KEY,
      "https://gateway.ai.cloudflare.com/v1/acct/gw/anthropic//",
    );
    expect(await collect(await m.stream({ system: "S", messages: [{ role: "user", content: "hi" }] })))
      .toEqual(["안녕", "하세요"]);
  });

  it("실패 응답 본문을 로그에 남기되 클라이언트 오류에는 싣지 않는다", async () => {
    // 403의 사유(permission_error인지 credit인지)는 본문에만 있다. 상태코드만 남기면
    // 프로덕션에서 원인을 알 수 없다. 반대로 details에 실으면 리뷰어에게 새어 나간다.
    const body = '{"type":"error","error":{"type":"permission_error","message":"not allowed"}}';
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(403, body);

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(
        model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] }),
      ).rejects.toMatchObject({
        code: "CLAUDE_API_ERROR",
        status: 502,
        message: "Claude API 오류 (403)",
        details: undefined,
      });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(String(spy.mock.calls[0][0])).toContain("permission_error");
    } finally {
      spy.mockRestore();
    }
  });

  it("AI Gateway 로그에 본문을 남기지 않는 헤더를 항상 보낸다", async () => {
    // 이 헤더가 빠지면 리뷰어 답변 전문이 게이트웨이 로그에 쌓인다(ADR-038).
    // 대시보드 설정이 아니라 코드가 보증하는 항목이므로 회귀를 여기서 막는다.
    // 헤더 불일치 시 인터셉터가 매치되지 않아 disableNetConnect가 테스트를 실패시킨다.
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({
        path: "/v1/messages",
        method: "POST",
        headers: { "cf-aig-collect-log-payload": "false" },
      })
      .reply(200, SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });

    const source = await model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] });
    expect(await collect(source)).toEqual(["안녕", "하세요"]);
  });

  /**
   * 주입한 fetch로 나가는지 고정한다. 이게 풀리면 모델 호출이 EgressRelay를 우회해
   * 워커 colo에서 그대로 나가고, 지역 차단(ADR-041)이 조용히 되살아난다.
   * disableNetConnect가 걸려 있으므로 전역 fetch로 샜다면 여기서 실패한다.
   */
  it("주입한 fetch로 요청을 보낸다 (전역 fetch를 쓰지 않는다)", async () => {
    const seen: string[] = [];
    const fake: typeof fetch = async (input) => {
      seen.push(String(input));
      return new Response(SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });
    };

    const m = claudeInterviewerModel(env.ANTHROPIC_API_KEY, undefined, fake);
    expect(await collect(await m.stream({ system: "S", messages: [{ role: "user", content: "hi" }] })))
      .toEqual(["안녕", "하세요"]);
    expect(seen).toEqual(["https://api.anthropic.com/v1/messages"]);
  });

  it("주입한 fetch는 baseUrl 재지정과 함께 동작한다", async () => {
    const seen: string[] = [];
    const fake: typeof fetch = async (input) => {
      seen.push(String(input));
      return new Response(SSE_FIXTURE, { headers: { "content-type": "text/event-stream" } });
    };

    const m = claudeInterviewerModel(env.ANTHROPIC_API_KEY, "https://gw.example/v1/a/g/anthropic", fake);
    await collect(await m.stream({ system: "S", messages: [{ role: "user", content: "hi" }] }));
    expect(seen).toEqual(["https://gw.example/v1/a/g/anthropic/v1/messages"]);
  });

  it("텍스트가 아닌 이벤트(message_start/stop)는 건너뛰고 텍스트 델타만 방출한다", async () => {
    const fixture =
      'data: {"type":"message_start","message":{"id":"x"}}\n\n' +
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"A"}}\n\n' +
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"B"}}\n\n' +
      'data: {"type":"message_stop"}\n\n';
    fetchMock
      .get("https://api.anthropic.com")
      .intercept({ path: "/v1/messages", method: "POST" })
      .reply(200, fixture, { headers: { "content-type": "text/event-stream" } });

    const source = await model().stream({ system: "S", messages: [{ role: "user", content: "hi" }] });
    expect(await collect(source)).toEqual(["A", "B"]);
  });
});
