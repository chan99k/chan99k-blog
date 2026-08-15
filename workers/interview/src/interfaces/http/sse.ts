/**
 * SSE 프레이밍 — 전송 계층의 관심사다. 유스케이스는 문자열 스트림만 돌려주고,
 * 그걸 어떤 프레임으로 감싸 내보낼지는 여기서만 안다.
 */
export async function* stubStreamer(content: string): AsyncIterable<string> {
  const words = content.split(" ");
  for (let i = 0; i < words.length; i++) {
    yield i < words.length - 1 ? words[i] + " " : words[i];
  }
}

export function streamResponse(
  source: AsyncIterable<string>,
  onFinish?: (full: string) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let full = "";
      try {
        for await (const chunk of source) {
          full += chunk;
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "text", text: chunk })}\n\n`),
          );
        }
        if (onFinish) await onFinish(full); // 세션 저장 + 예산 누적
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`),
        );
      } catch {
        // 스트림 중단 또는 onFinish(저장) 실패 — close 이전이므로 enqueue 유효
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "error", message: "스트림 처리 실패" })}\n\n`),
        );
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-accel-buffering": "no",
    },
  });
}
