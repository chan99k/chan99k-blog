import { parseVerdictTail, safeVisibleEnd } from "../../domain/drill/VerdictTail";
import { parseClosingReport, safeReportEnd } from "../../domain/interview/ClosingReport";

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
  /** 돌려준 객체는 finish 프레임에 합쳐진다 */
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

/**
 * 면접 마무리 답에서 종료 리포트 꼬리를 벗기며 흘린다. 리포트는 finish 프레임으로 따로
 * 나가므로 본문 텍스트에 섞이면 안 된다. 원문(꼬리 포함)은 raw()로 꺼내 onComplete 가 쓴다.
 */
export function withoutClosingTail(source: AsyncIterable<string>): {
  stream: AsyncIterable<string>;
  raw(): string;
} {
  let full = "";
  async function* strip() {
    let emitted = 0;
    for await (const chunk of source) {
      full += chunk;
      const end = safeReportEnd(full);
      if (end > emitted) {
        yield full.slice(emitted, end);
        emitted = end;
      }
    }
    const { visible, report } = parseClosingReport(full);
    // report가 있으면 visible은 꼬리 앞 공백이 trimEnd로 정리된 문자열이라, emitted(원문
    // 기준 길이)로 그대로 슬라이스하면 정리된 공백만큼 글자가 빠진다. report가 있을 때는
    // 원문에서 이미 내보낸 부분을 trimEnd한 길이로 다시 맞춘다(이미 내보낸 끝 공백은
    // 되돌릴 수 없으므로 그만큼은 화면에 남는다 — 아래 sse.test.ts 회귀 케이스로 고정).
    const done = report ? full.slice(0, emitted).trimEnd().length : emitted;
    if (visible.length > done) yield visible.slice(done);
  }
  return { stream: strip(), raw: () => full };
}
