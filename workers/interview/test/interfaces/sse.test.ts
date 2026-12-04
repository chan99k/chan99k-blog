import { describe, it, expect } from "vitest";
import { stubStreamer, streamResponse } from "../../src/interfaces/http/sse";
import { chatStreamResponse, withoutClosingTail } from "../../src/interfaces/http/sse";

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

  it("withoutClosingTail: 꼬리가 청크 경계에 걸쳐도 보이는 텍스트에는 꼬리가 섞이지 않고, raw()는 원문 전체다", async () => {
    async function* chunks(): AsyncIterable<string> {
      yield "본문 <rep";
      yield "ort><summary>s</summary><strengths>st</strengths><weaknesses>w</weaknesses><next>n</next></report>";
    }
    const { stream, raw } = withoutClosingTail(chunks());
    let out = "";
    for await (const ch of stream) out += ch;
    expect(out.trim()).toBe("본문");
    expect(out).not.toContain("<report");
    expect(raw()).toBe(
      "본문 <report><summary>s</summary><strengths>st</strengths><weaknesses>w</weaknesses><next>n</next></report>",
    );
  });

  it("withoutClosingTail: 꼬리가 없으면('<' 포함 평문) 원문 전체가 나간다", async () => {
    async function* chunks(): AsyncIterable<string> {
      yield "a < b 이다";
    }
    const { stream } = withoutClosingTail(chunks());
    let out = "";
    for await (const ch of stream) out += ch;
    expect(out).toBe("a < b 이다");
  });

  it("withoutClosingTail: 꼬리가 깨지면(</report> 누락) 붙잡아 둔 글자까지 원문 전체가 나간다", async () => {
    async function* chunks(): AsyncIterable<string> {
      yield "본문 <report><summary>s</summary><strengths>st</strengths><weaknesses>w</weaknesses><next>n</next>";
    }
    const { stream, raw } = withoutClosingTail(chunks());
    let out = "";
    for await (const ch of stream) out += ch;
    expect(out).toBe(raw());
  });

  it("withoutClosingTail + streamResponse: onFinish가 꼬리 포함 원문을 받고 반환값이 finish 프레임에 그대로 실린다", async () => {
    async function* chunks(): AsyncIterable<string> {
      yield "본문 <report><summary>s</summary><strengths>st</strengths><weaknesses>w</weaknesses><next>n</next></report>";
    }
    const visible = withoutClosingTail(chunks());
    let receivedFull = "";
    const res = streamResponse(
      visible.stream,
      async (full) => {
        receivedFull = full;
        return { ended: true, report: { summary: "s", strengths: "st", weaknesses: "w", next: "n" } };
      },
      visible.raw,
    );
    const text = await res.text();
    expect(receivedFull).toContain("<report>");
    const finishLine = text
      .split("\n")
      .find((line) => line.startsWith("data: ") && line.includes('"type":"finish"'));
    expect(JSON.parse(finishLine!.slice("data: ".length))).toEqual({
      type: "finish",
      finishReason: "stop",
      ended: true,
      report: { summary: "s", strengths: "st", weaknesses: "w", next: "n" },
    });
  });

  it("withoutClosingTail: 꼬리 앞 공백 3자 이상 + 꼬리 뒤 텍스트가 있어도 글자가 빠지지 않는다 (회귀)", async () => {
    async function* chunks(): AsyncIterable<string> {
      yield "본문\n\n\n<rep";
      yield "ort><summary>s</summary><strengths>st</strengths><weaknesses>w</weaknesses><next>n</next></report>뒤에";
    }
    const { stream } = withoutClosingTail(chunks());
    let out = "";
    for await (const ch of stream) out += ch;
    expect(out).not.toContain("<report");
    // 이미 내보낸 끝 공백은 되돌릴 수 없어 공백이 중복될 수 있지만, 글자는 빠지면 안 된다
    expect(out).toContain("뒤에");
    expect(out).toBe("본문\n\n\n\n\n뒤에");
  });
});

describe("chatStreamResponse (C9K-432, PR #44 리뷰 M1)", () => {
  it("방문자가 끊으면(cancel) 사건 반복을 멈추고 onCancel 을 부른다", async () => {
    let cancelled = 0;
    let finalized = false;
    async function* events() {
      try {
        yield { type: "text" as const, text: "a" };
        yield { type: "text" as const, text: "b" };
      } finally {
        finalized = true;
      }
    }
    const res = chatStreamResponse(events(), 3, async () => void (cancelled += 1));
    expect(res.headers.get("x-turns-remaining")).toBe("3");
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toBe(1);
    expect(finalized).toBe(true);
  });

  it("pull 이 상류를 기다리는 중에 끊겨도 onCancel(abort)이 먼저 불려 기다림이 풀린다 (PR #44 재리뷰 N2)", async () => {
    const upstream = new AbortController();
    async function* events(): AsyncGenerator<{ type: "text"; text: string }> {
      yield { type: "text", text: "a" };
      // 상류 응답을 기다리는 모습. abort 되기 전에는 끝나지 않는다
      await new Promise((_, reject) => upstream.signal.addEventListener("abort", () => reject(new Error("abort"))));
      yield { type: "text", text: "b" };
    }
    const res = chatStreamResponse(events(), null, async () => upstream.abort());
    const reader = res.body!.getReader();
    await reader.read();
    // 두 번째 pull 이 기다리는 중
    const pending = reader.read();
    await reader.cancel();
    expect(upstream.signal.aborted).toBe(true);
    await pending.catch(() => undefined);
  });

  it("사건이 던지면 error 프레임으로 닫는다", async () => {
    async function* events(): AsyncGenerator<{ type: "text"; text: string }> {
      yield { type: "text", text: "a" };
      throw new Error("끊김");
    }
    const text = await chatStreamResponse(events(), null).text();
    expect(text).toContain('"type":"text"');
    expect(text).toContain('"type":"error"');
  });
});
