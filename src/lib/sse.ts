import type { ClosingReport } from "@interview-domain/interview/ClosingReport";

/** finish 프레임. 오늘의 질문은 판정 필드를, 면접은 닫힘 여부(ended)와 종료 리포트(report)를 싣는다 */
export interface FinishFrame {
  type: "finish";
  finishReason?: string;
  turn?: number;
  selfReport?: "stuck" | "answered" | null;
  modelVerdict?: "sufficient" | "insufficient" | "wrong" | null;
  done?: boolean;
  /** 면접 세션이 이번 턴으로 닫혔는가 */
  ended?: boolean;
  /** 닫힌 면접의 종료 리포트. 서버가 만들지 못했으면 null */
  report?: ClosingReport | null;
  /** 닫힌 면접을 서버가 세션 기록으로 남겼는가. 닫히지 않은 턴은 false 다 */
  recorded?: boolean;
}

export interface SseCallbacks {
  onText: (text: string) => void;
  onFinish: (frame: FinishFrame) => void;
  onError: (message: string) => void;
}

const EOF_MESSAGE =
  "응답을 받는 중 연결이 끊어졌습니다. 잠시 후 다시 시도해 주세요.";

// 워커 프레임: data: {json}\n\n (type: text|finish|error)
export async function parseSseStream(
  body: ReadableStream<Uint8Array>,
  cb: SseCallbacks,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminated = false;
  try {
    for (; !terminated; ) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while (!terminated && (sep = buffer.indexOf("\n\n")) !== -1) {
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
        else if (frame.type === "finish") {
          cb.onFinish(frame as FinishFrame);
          terminated = true;
        } else if (frame.type === "error") {
          cb.onError(frame.message ?? "스트림 오류");
          terminated = true;
        }
      }
    }
    if (!terminated) cb.onError(EOF_MESSAGE);
  } finally {
    reader.releaseLock();
  }
}
