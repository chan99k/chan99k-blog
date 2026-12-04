import type { ChatModel, ChatModelEvent, ChatModelRequest } from "../../application/ports";
import { CHAT_MODEL } from "../../domain/chat/Estimates";
import { AppError } from "../../errors";

const DEFAULT_BASE_URL = "https://api.anthropic.com";
const ERROR_BODY_LOG_LIMIT = 512;

/**
 * 채팅 모델 어댑터(C9K-432). 면접 어댑터(ClaudeInterviewerModel)와 같은 경로로 나간다: AI Gateway(ADR-038),
 * EgressRelay(ADR-042, fetchImpl), 본문을 로그에 남기지 않는 헤더. 다른 점은 셋이다.
 * - 도구(read_section)를 쓴다. 도구 입력은 조각(input_json_delta)으로 오므로 블록이 끝날 때 붙여 푼다
 * - 사용량을 읽는다. message_start 의 입력과 캐시 토큰, message_delta 의 출력 토큰이다. 비용 정산의 근거다
 * - 항상 붙는 묶음에 프롬프트 캐시 표시를 단다. Gateway 를 거쳐도 적중한다는 것은 가정이다(Estimates.ts)
 */
export function claudeChatModel(apiKey: string, baseUrl?: string, fetchImpl: typeof fetch = fetch): ChatModel {
  const url = `${(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "")}/v1/messages`;
  return {
    call: async (req) => {
      let res: Response;
      try {
        res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          // 방문자의 질문이 AI Gateway 로그에 남지 않게 한다(ADR-038, backend.md 원칙)
          "cf-aig-collect-log-payload": "false",
        },
        body: JSON.stringify(toRequestBody(req)),
        signal: req.signal,
        });
      } catch (error) {
        // 끊김이나 턴 마감으로 끊은 호출. 처리되지 않은 오류(500)가 아니라 상류 실패로 돌려 환불 경로로 보낸다
        if (req.signal?.aborted) throw new AppError("CLAUDE_API_ERROR", 504, "Claude 호출이 시간 안에 끝나지 않았습니다");
        throw error;
      }
      if (res.ok && res.body) return parseChatStream(res.body);

      let body = "";
      try {
        body = (await res.text()).slice(0, ERROR_BODY_LOG_LIMIT);
      } catch {
        body = "(본문 읽기 실패)";
      }
      console.error(
        `[claude-chat] ${res.status} colo=${res.headers.get("cf-ray")?.split("-").pop() ?? "-"}` +
          ` request-id=${res.headers.get("request-id") ?? "-"} body=${body}`,
      );
      throw new AppError("CLAUDE_API_ERROR", 502, `Claude API 오류 (${res.status})`);
    },
  };
}

export function toRequestBody(req: ChatModelRequest): Record<string, unknown> {
  return {
    model: CHAT_MODEL,
    max_tokens: req.maxTokens,
    stream: true,
    thinking: { type: "disabled" },
    system: req.system.map((s) => ({
      type: "text",
      text: s.text,
      ...(s.cache ? { cache_control: { type: "ephemeral" } } : {}),
    })),
    messages: req.messages,
    tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
    tool_choice: { type: req.toolChoice },
  };
}

interface OpenTool {
  id: string;
  name: string;
  json: string;
}

/**
 * 상류 스트림을 포트의 사건으로 바꾼다. 끝 표시(message_stop) 없이 끊기면 던진다. 잘린 답을 정상 답으로 정산하고
 * 기록하지 않으려는 것이다. 소비자가 중간에 멈추면 본문을 취소해 상류 연결을 놓는다.
 */
export async function* parseChatStream(body: ReadableStream<Uint8Array>): AsyncIterable<ChatModelEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const open = new Map<number, OpenTool>();
  const state = { stopped: false };
  let buffer = "";
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of raw.split("\n")) {
          if (!line.startsWith("data:")) continue;
          let evt: unknown;
          try {
            evt = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          yield* eventsOf(evt, open, state);
        }
      }
    }
    finished = true;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
  }
  if (!state.stopped) {
    console.error("[claude-chat] stream ended without message_stop");
    throw new AppError("CLAUDE_API_ERROR", 502, "Claude 스트림이 끝 표시 없이 끊겼습니다");
  }
}

const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

/** Messages API 스트리밍 이벤트 하나를 포트의 이벤트로 바꾼다 */
export function* eventsOf(
  evt: unknown,
  open: Map<number, OpenTool>,
  state: { stopped: boolean } = { stopped: false },
): Iterable<ChatModelEvent> {
  const e = evt as {
    type?: string;
    index?: number;
    message?: { usage?: Record<string, unknown> };
    error?: { type?: string };
    content_block?: { type?: string; id?: string; name?: string };
    delta?: { type?: string; text?: string; partial_json?: string };
    usage?: Record<string, unknown>;
  };
  switch (e?.type) {
    case "message_stop":
      state.stopped = true;
      return;
    case "error": {
      // 스트림 도중의 상류 오류(overloaded_error 등). 응답은 이미 200 이라 여기서 던져야 환불 경로로 간다.
      // 오류의 종류만 남긴다(본문에 요청 내용이 섞일 수 있다)
      const kind = typeof e.error?.type === "string" ? e.error.type.replace(/[^a-z_]/g, "").slice(0, 40) : "unknown";
      console.error(`[claude-chat] stream error type=${kind}`);
      throw new AppError("CLAUDE_API_ERROR", 502, `Claude 스트림 오류 (${kind})`);
    }
    case "message_start": {
      const u = e.message?.usage ?? {};
      yield {
        type: "usage",
        usage: {
          input: num(u.input_tokens),
          // 출력은 message_delta 의 누적값만 쓴다. 여기 값(보통 1)을 더하면 두 번 센다
          output: 0,
          cacheRead: num(u.cache_read_input_tokens),
          cacheWrite: num(u.cache_creation_input_tokens),
        },
      };
      return;
    }
    case "content_block_start":
      if (e.content_block?.type === "tool_use" && typeof e.index === "number") {
        open.set(e.index, { id: e.content_block.id ?? "", name: e.content_block.name ?? "", json: "" });
      }
      return;
    case "content_block_delta":
      if (e.delta?.type === "text_delta" && e.delta.text) yield { type: "text", text: e.delta.text };
      else if (e.delta?.type === "input_json_delta" && typeof e.index === "number") {
        const tool = open.get(e.index);
        if (tool) tool.json += e.delta.partial_json ?? "";
      }
      return;
    case "content_block_stop": {
      const tool = typeof e.index === "number" ? open.get(e.index) : undefined;
      if (!tool) return;
      open.delete(e.index as number);
      let input: unknown = {};
      try {
        input = tool.json ? JSON.parse(tool.json) : {};
      } catch {
        input = {};
      }
      yield { type: "tool_use", id: tool.id, name: tool.name, input };
      return;
    }
    case "message_delta":
      // output_tokens 는 그 호출의 누적값이다. 입력 쪽은 message_start 가 이미 냈으니 0 이다
      yield {
        type: "usage",
        usage: { input: 0, output: num(e.usage?.output_tokens), cacheRead: 0, cacheWrite: 0 },
      };
      return;
  }
}
