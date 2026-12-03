import type { InterviewerModel, ModelRequest } from "../../application/ports";
import { AppError } from "../../errors";

/**
 * 기본 오리진. Cloudflare AI Gateway를 경유하려면 ANTHROPIC_BASE_URL로 덮어쓴다
 * (`https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/anthropic`).
 *
 * 왜 변수인가 — 2026-08-17 실측에서 Workers가 api.anthropic.com을 직접 부르면
 * 403 forbidden("Request not allowed")이 났다. 같은 키·같은 본문이 로컬에서는 200이고,
 * 응답에 Anthropic `request-id`가 없어 앱에 닿지도 못한 것으로 확인됐다.
 * 우회 경로를 코드가 아니라 설정으로 두면, 실패 시 변수만 지우고 재배포해 되돌릴 수 있다.
 */
const DEFAULT_BASE_URL = "https://api.anthropic.com";

/** 로그에 남길 오류 본문 상한. 전량을 남기지 않는다 — 로그는 무한하지 않다 */
const ERROR_BODY_LOG_LIMIT = 512;

/**
 * 403 forbidden("Request not allowed")의 정체: Anthropic은 홍콩을 지원 지역으로
 * 두지 않는다(anthropic.com/supported-countries). AI Gateway가 요청을 HKG colo에서
 * 내보내면 Anthropic 엣지가 앱에 닿기 전에 잘라낸다. 그래서 응답에 정식 에러
 * envelope도 request-id도 없다. 우리 요청 내용의 문제가 아니라 경유지의 문제다.
 *
 * 재시도는 답이 아니다. 2026-08-31 실측에서 한 요청 안의 재시도 27회가 전부 HKG로
 * 나갔다. 한 번 정해진 egress colo는 그 호출 안에서 다시 뽑히지 않는다. 요청 9배
 * 증폭이 AI Gateway 자체 rate limit(429)만 추가로 불렀다. 되돌린 이유다.
 *
 * 성공 응답의 colo도 남긴다. 어느 경유지가 통하는지가 이 문제의 유일한 관측값이고,
 * 실패만 찍으면 "지금 잘 되는 이유"를 영영 모른다.
 */
const colo = (res: Response) => res.headers.get("cf-ray")?.split("-").pop() ?? "-";

async function readErrorBody(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, ERROR_BODY_LOG_LIMIT);
  } catch {
    return "(본문 읽기 실패)";
  }
}

/**
 * `fetchImpl`은 "어디서 나가는가"를 바꾸는 자리다. 워커는 여기에 Durable Object를
 * 거치는 fetch를 넣어 egress colo를 도쿄로 고정한다(`infrastructure/egress`). 이
 * 어댑터 자신은 경유지를 모른다 — 알면 로컬 연습 런타임과 테스트가 같이 끌려온다.
 * 기본값이 전역 fetch라 주입하지 않는 호출부는 동작이 바뀌지 않는다.
 */
export function claudeInterviewerModel(
  apiKey: string,
  baseUrl?: string,
  fetchImpl: typeof fetch = fetch,
): InterviewerModel {
  // 끝 슬래시를 흘려보내면 //v1/messages가 되어 404가 난다. 여기서 한 번만 정리한다.
  const url = `${(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "")}/v1/messages`;
  return {
    stream: async (req: ModelRequest) => {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          // AI Gateway 로그에 본문을 남기지 않는다. 요청 본문 = 리뷰어가 쓴 답변 전문이라,
          // 고지하지 않은 제3자 저장소에 타인의 입력이 쌓인다(ADR-038). 메타데이터
          // (토큰 수·비용·상태코드)는 계속 남으므로 예산 관측은 잃지 않는다.
          // 대시보드 토글이 아니라 여기 두는 이유: 토글은 아무도 다시 확인하지 않고,
          // 게이트웨이를 재생성하면 기본값(true)으로 조용히 돌아간다.
          // 게이트웨이를 경유하지 않을 때는 Anthropic이 모르는 헤더라 무시된다.
          "cf-aig-collect-log-payload": "false",
        },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: req.maxTokens ?? 2048,
          stream: true,
          thinking: { type: "disabled" }, // 비용 통제: 면접 응답에 사고 토큰 불필요
          system: req.system,
          messages: req.messages,
        }),
      });

      if (res.ok && res.body) {
        console.log(`[claude] ok colo=${colo(res)}`);
        return parseClaudeStream(res.body);
      }

      // 본문은 로그로만 남긴다. AppError.details는 onError(index.ts)가 응답에 그대로
      // 실어 보내므로, 거기 넣으면 업스트림 오류 내용이 리뷰어에게 노출된다.
      // 이 로그가 없으면 `wrangler tail`에 상태코드조차 남지 않아(요청은 Ok로 찍힌다)
      // 프로덕션 실패를 curl로 재현하는 것 말고는 진단 수단이 없다 — 2026-08-17 실사고.
      // 헤더로 "누가 거부했는가"를 가른다. request-id가 있으면 요청이 Anthropic
      // 내부까지 도달한 것이고, cf-mitigated가 찍히면 앞단 WAF가 막은 것이다.
      console.error(
        `[claude] ${res.status} ${res.statusText}` +
          ` colo=${colo(res)}` +
          ` cf-mitigated=${res.headers.get("cf-mitigated") ?? "-"}` +
          ` request-id=${res.headers.get("request-id") ?? "-"}` +
          ` body=${await readErrorBody(res)}`,
      );
      throw new AppError("CLAUDE_API_ERROR", 502, `Claude API 오류 (${res.status})`);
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
      const text = textOf(JSON.parse(json));
      if (text) return text;
    } catch {
      // 부분 프레임/비JSON 라인 무시
    }
  }
  return null;
}

/**
 * Messages API 스트리밍 이벤트 하나에서 텍스트 델타를 꺼낸다.
 *
 * SSE 프레이밍과 분리해 두는 이유: `claude` CLI의 `--output-format stream-json`이
 * 뱉는 `{"type":"stream_event","event":{...}}`의 `event`가 **바로 이 객체**다
 * (2026-08-17 실측). 프레이밍만 다르고 이벤트 스키마는 동일하므로,
 * 로컬 CLI 어댑터가 이 함수를 그대로 재사용한다.
 */
export function textOf(evt: unknown): string | null {
  const e = evt as { type?: string; delta?: { type?: string; text?: string } };
  if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
    return e.delta.text;
  }
  return null;
}
