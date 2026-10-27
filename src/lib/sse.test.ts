import { describe, it, expect, vi } from "vitest";
import { parseSseStream } from "./sse";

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

describe("parseSseStream", () => {
  it("text 프레임을 순서대로 onText로 전달하고 finish로 종료", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "text", text: "안녕" })}\n\n`,
      `data: ${JSON.stringify({ type: "text", text: "하세요" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText.mock.calls.map((c) => c[0])).toEqual(["안녕", "하세요"]);
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("프레임이 청크 경계에 걸쳐 쪼개져도 재조립한다", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const frame = `data: ${JSON.stringify({ type: "text", text: "조각" })}\n\n`;
    const mid = Math.floor(frame.length / 2);
    const stream = streamOf([frame.slice(0, mid), frame.slice(mid),
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`]);
    await parseSseStream(stream, { onText, onFinish, onError: vi.fn() });
    expect(onText).toHaveBeenCalledWith("조각");
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it("error 프레임은 onError로 전달", async () => {
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "error", message: "스트림 처리 실패" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText: vi.fn(), onFinish: vi.fn(), onError });
    expect(onError).toHaveBeenCalledWith("스트림 처리 실패");
  });

  it("파싱 불가능한 data 라인은 건너뛰고 이후 유효 프레임은 정상 전달", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: {oops\n\n`,
      `data: ${JSON.stringify({ type: "text", text: "유효한 텍스트" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText).toHaveBeenCalledOnce();
    expect(onText).toHaveBeenCalledWith("유효한 텍스트");
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("빈 data 라인은 건너뛴다", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: \n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onText).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("data가 아닌 라인은 건너뛴다", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `: ping\n\n`,
      `data: ${JSON.stringify({ type: "text", text: "정상 메시지" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText).toHaveBeenCalledOnce();
    expect(onText).toHaveBeenCalledWith("정상 메시지");
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("text 프레임에 text 필드가 없으면 빈 문자열로 onText 호출", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "text" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText).toHaveBeenCalledOnce();
    expect(onText).toHaveBeenCalledWith("");
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });
  it("finish 프레임의 판정 필드를 onFinish에 넘긴다 (오늘의 질문)", async () => {
    const onFinish = vi.fn();
    const finish = {
      type: "finish",
      finishReason: "stop",
      turn: 2,
      selfReport: "stuck",
      modelVerdict: "insufficient",
      done: true,
    };
    await parseSseStream(streamOf([`data: ${JSON.stringify(finish)}\n\n`]), {
      onText: vi.fn(),
      onFinish,
      onError: vi.fn(),
    });
    expect(onFinish).toHaveBeenCalledWith(finish);
  });

  it("finish 프레임의 닫힘 여부와 종료 리포트를 onFinish에 넘긴다 (면접)", async () => {
    const onFinish = vi.fn();
    const finish = {
      type: "finish",
      finishReason: "stop",
      ended: true,
      report: {
        summary: "요약",
        strengths: "강점",
        weaknesses: "약점",
        next: "다음",
      },
    };
    await parseSseStream(streamOf([`data: ${JSON.stringify(finish)}\n\n`]), {
      onText: vi.fn(),
      onFinish,
      onError: vi.fn(),
    });
    expect(onFinish).toHaveBeenCalledWith(finish);
  });

  it("닫혔지만 리포트가 null 인 finish 프레임도 그대로 넘긴다", async () => {
    const onFinish = vi.fn();
    const finish = {
      type: "finish",
      finishReason: "stop",
      ended: true,
      report: null,
    };
    await parseSseStream(streamOf([`data: ${JSON.stringify(finish)}\n\n`]), {
      onText: vi.fn(),
      onFinish,
      onError: vi.fn(),
    });
    expect(onFinish).toHaveBeenCalledWith(finish);
  });
});
