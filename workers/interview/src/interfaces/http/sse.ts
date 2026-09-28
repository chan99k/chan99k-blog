import { parseVerdictTail, safeVisibleEnd } from "../../domain/drill/VerdictTail";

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
  /** 돌려준 객체는 finish 프레임에 합쳐진다. 면접 라우트는 아무것도 돌려주지 않는다 */
  onFinish?: (full: string) => Promise<void | Record<string, unknown>>,
  /** onFinish에 넘길 원문. 없으면 내보낸 텍스트를 모은 것이다(꼬리를 벗긴 스트림일 때 필요) */
  raw?: () => string,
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
        const extra = onFinish ? await onFinish(raw ? raw() : full) : undefined; // 세션 저장 + 예산 누적
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "finish", finishReason: "stop", ...(extra ?? {}) })}\n\n`,
          ),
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

/**
 * 오늘의 질문 답에서 판정 꼬리를 벗기며 흘린다. 꼬리는 기록용이라 화면에 나가면 안 된다.
 * 원문(꼬리 포함)은 raw()로 따로 꺼내 onFinish가 기록에 쓴다.
 */
export function withoutVerdictTail(source: AsyncIterable<string>): {
  stream: AsyncIterable<string>;
  raw(): string;
} {
  let full = "";
  async function* strip() {
    let emitted = 0;
    for await (const chunk of source) {
      full += chunk;
      const end = safeVisibleEnd(full);
      if (end > emitted) {
        yield full.slice(emitted, end);
        emitted = end;
      }
    }
    // 끝났으니 붙잡아 둔 글자를 정리한다. 꼬리가 깨졌으면 visible = full이라 전부 나간다
    const visible = parseVerdictTail(full).visible;
    if (visible.length > emitted) yield visible.slice(emitted);
  }
  return { stream: strip(), raw: () => full };
}
