import { describe, it, expect } from "vitest";
import { stubStreamer, streamResponse } from "../src/lib/sse";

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
});
