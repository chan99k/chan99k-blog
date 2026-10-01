import { describe, it, expect } from "vitest";
import { stubStreamer, streamResponse } from "../../src/interfaces/http/sse";

async function readAll(res: Response): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value);
  }
  return out;
}

describe("sse", () => {
  it("stubStreamer emits deterministic chunks", async () => {
    const chunks: string[] = [];
    for await (const ch of stubStreamer("hello world")) chunks.push(ch);
    expect(chunks).toEqual(["hello ", "world"]);
  });

  it("streamResponse frames chunks and a finish event", async () => {
    const res = streamResponse(stubStreamer("a b"));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const body = await readAll(res);
    expect(body).toContain('data: {"type":"text","text":"a "}');
    expect(body).toContain('data: {"type":"text","text":"b"}');
    expect(body).toContain('data: {"type":"finish","finishReason":"stop"}');
  });

  it("streamResponse calls onFinish with the full text", async () => {
    let captured = "";
    const res = streamResponse(stubStreamer("x y"), async (full) => { captured = full; });
    await readAll(res);
    expect(captured).toBe("x y");
  });

  it("streams large content without dropping chunks (과대 입력)", async () => {
    const words = Array.from({ length: 500 }, (_, i) => `w${i}`);
    const res = streamResponse(stubStreamer(words.join(" ")));
    const body = await readAll(res);
    // 단어 수만큼 text 프레임 + finish 프레임 1개, 순서·개수 보존 확인
    expect(body.match(/"type":"text"/g)?.length).toBe(500);
    expect(body.match(/"type":"finish"/g)?.length).toBe(1);
    // 첫 청크는 후행 공백("w0 "), 마지막은 공백 없음("w499") — 순서 보존 확인
    expect(body.indexOf('"w0 "')).toBeLessThan(body.indexOf('"w499"'));
    expect(body.indexOf('"w499"')).toBeLessThan(body.indexOf('"type":"finish"'));
  });

  it("onFinish 성공 시 finish 프레임이 나온다", async () => {
    const res = streamResponse(stubStreamer("a b"), async () => {});
    const body = await readAll(res);
    expect(body).toContain('"type":"finish"');
    expect(body).not.toContain('"type":"error"');
  });

  it("onFinish 실패 시 finish 대신 error 프레임이 나온다", async () => {
    const res = streamResponse(stubStreamer("a b"), async () => {
      throw new Error("KV write 실패");
    });
    const body = await readAll(res);
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('"type":"finish"');
    // 텍스트 청크는 error 이전에 이미 전송됨
    expect(body.indexOf('"type":"text"')).toBeLessThan(body.indexOf('"type":"error"'));
  });

  it("소스가 스트림 도중 throw하면 error 프레임을 낸다 (Claude 스트림 중단)", async () => {
    async function* broken(): AsyncIterable<string> {
      yield "부분 ";
      throw new Error("스트림 끊김");
    }
    const res = streamResponse(broken());
    const body = await readAll(res);
    expect(body).toContain('"type":"text","text":"부분 "');
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('"type":"finish"');
  });
});
