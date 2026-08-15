import { env, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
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
