import type { InterviewerModel, ModelRequest } from "../../application/ports";
import { AppError } from "../../errors";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

export function claudeInterviewerModel(apiKey: string): InterviewerModel {
  return {
    stream: async (req: ModelRequest) => {
      const res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: 2048,
          stream: true,
          thinking: { type: "disabled" }, // 비용 통제: 면접 응답에 사고 토큰 불필요
          system: req.system,
          messages: req.messages,
        }),
      });
      if (!res.ok || !res.body) {
        throw new AppError("CLAUDE_API_ERROR", 502, `Claude API 오류 (${res.status})`);
      }
      return parseClaudeStream(res.body);
    },
  };
}

async function* parseClaudeStream(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const text = extractTextDelta(rawEvent);
      if (text) yield text;
    }
  }
}

function extractTextDelta(rawEvent: string): string | null {
  for (const line of rawEvent.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const json = line.slice(5).trim();
    if (!json || json === "[DONE]") continue;
    try {
      const evt = JSON.parse(json) as {
        type?: string;
        delta?: { type?: string; text?: string };
      };
      if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta" && evt.delta.text) {
        return evt.delta.text;
      }
    } catch {
      // 부분 프레임/비JSON 라인 무시
    }
  }
  return null;
}
