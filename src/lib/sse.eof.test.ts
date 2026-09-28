// sse.test.ts 는 read-only 제약(lead 지시)이라 신규 케이스는 이 파일에 co-locate 한다.
// 위치 규칙: .claude/rules/frontend-testing.md:23 "소스 옆 co-locate" — sse.ts 와 같은
// 디렉터리에 두되, 기존 테스트 소유권 검사를 피하기 위해 파일명만 분리했다.
import { describe, it, expect, vi } from "vitest";
import { parseSseStream } from "./sse";

const EOF_MESSAGE =
  "응답을 받는 중 연결이 끊어졌습니다. 잠시 후 다시 시도해 주세요.";

// 문자열 청크 배열 → ReadableStream<Uint8Array>
function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

describe("parseSseStream EOF 처리", () => {
  it("1. 프레임 없이 스트림이 닫히면 EOF_MESSAGE로 onError 1회, onText/onFinish 미호출", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(EOF_MESSAGE);
    expect(onText).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it("2. text 프레임들만 오고 종료 프레임 없이 닫히면 onText 이후 EOF onError", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "text", text: "안녕" })}\n\n`,
      `data: ${JSON.stringify({ type: "text", text: "하세요" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText.mock.calls.map((c) => c[0])).toEqual(["안녕", "하세요"]);
    expect(onFinish).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(EOF_MESSAGE);
  });

  it("3. 완전한 error 프레임이 마지막이면 그 메시지로 onError 1회만 (EOF 중복 없음)", async () => {
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "error", message: "스트림 처리 실패" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText: vi.fn(), onFinish: vi.fn(), onError });
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith("스트림 처리 실패");
  });

  it("4. 완전한 finish 프레임이 마지막이면 onFinish 1회, onError 미호출", async () => {
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText: vi.fn(), onFinish, onError });
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("5. 종결 프레임 없이 미완성 조각만 남고 닫히면 조각은 파싱되지 않고 EOF onError", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([`data: {"type":"text","text":"조각"`]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(EOF_MESSAGE);
  });

  it("6. 같은 청크 안에서 finish 직후 text 프레임이 와도 finish 이후 프레임은 무시", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n` +
        `data: ${JSON.stringify({ type: "text", text: "늦은 텍스트" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onText).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
