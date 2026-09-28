/** finish 프레임. 오늘의 질문은 판정 필드를 싣고, 면접은 finishReason뿐이다 */
export interface FinishFrame {
  type: "finish";
  finishReason?: string;
  turn?: number;
  selfReport?: "stuck" | "answered" | null;
  modelVerdict?: "sufficient" | "insufficient" | "wrong" | null;
  done?: boolean;
}

export interface SseCallbacks {
  onText: (text: string) => void;
  onFinish: (frame: FinishFrame) => void;
  onError: (message: string) => void;
}

// 워커 프레임: data: {json}\n\n (type: text|finish|error)
export async function parseSseStream(
  body: ReadableStream<Uint8Array>,
  cb: SseCallbacks,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const line = event.trim();
        if (!line.startsWith("data:")) continue;
        const json = line.slice(5).trim();
        if (!json) continue;
        let frame: { type: string; text?: string; message?: string } & Omit<FinishFrame, "type">;
        try {
          frame = JSON.parse(json);
        } catch {
          continue; // 파싱 불가 프레임은 무시
        }
        if (frame.type === "text") cb.onText(frame.text ?? "");
        else if (frame.type === "finish") cb.onFinish(frame as FinishFrame);
        else if (frame.type === "error") cb.onError(frame.message ?? "스트림 오류");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
