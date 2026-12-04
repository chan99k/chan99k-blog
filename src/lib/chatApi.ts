/**
 * 초대 채팅의 브라우저 쪽 통로(ADR-045, 조각 5 C9K-432). 워커의 `/api/chat/*` 세 경로만 부른다.
 *
 * - `GET /api/chat/status`: 동의했는가, 몇 번 남았는가. 꺼져 있으면 `{ enabled: false }`, 익명이면 401
 * - `POST /api/chat/consent`: 두 항목의 동의를 따로 보낸다(`{ transfer, records }`). 돌려받는 것은 status 와 같은 모양
 * - `POST /api/chat/ask`: `{ question, history, selection? }` 를 보내고 SSE 로 답을 받는다. selection 은 글에서 고른 부분의
 *   문서 이름, 문단 id, 위치뿐이다(조각 6). 고른 글자는 보내지 않는다(lib/selection.ts 의 selectionPayload)
 *
 * 이 모듈은 상태를 갖지 않는 함수만 둔다. fetch 는 주입받아 테스트가 가짜를 넣는다.
 * 익명 방문자는 status 의 401 에서 멈춘다. ask 는 status 가 "물어도 된다"고 한 뒤에만 부른다(decideBeforeAsk).
 * 그래서 익명 방문자의 요청은 모델에 닿지 않는다(ADR-036, 워커도 401 로 막는다).
 */
import type { ChatAnswer, ChatPart } from "@interview-domain/chat/ChatAnswer";
import type { HistoryTurn } from "@interview-domain/chat/ChatLimits";
import { MAX_QUESTION_CHARS } from "@interview-domain/chat/ChatLimits";
import type { ConsentItem } from "@interview-domain/chat/Consent";

export type { ChatAnswer, ChatPart, HistoryTurn, ConsentItem };

/** 서버에 보내는 선택 첨부. 문서 이름(`post:<slug>`), 문단 id, 문단 안의 시작과 끝 위치 */
export interface SelectionPayload {
  doc: string;
  paragraphs: { id: string; start: number; end: number }[];
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 워커가 돌려주는 상태. 채팅이 켜져 있을 때의 모양(ChatConsent.ts 의 ChatStatus) */
export interface ChatStatus {
  role: "owner" | "reviewer";
  consent: { transfer: boolean; records: boolean };
  /** 회수된 초대인가. 동의 판보다 먼저 본다(PR #53 리뷰 M3) */
  revoked: boolean;
  /** 만료된 초대인가 */
  expired: boolean;
  canAsk: boolean;
  /** 남은 질문 수. owner 는 null */
  turnsRemaining: number | null;
}

/**
 * 질문 앞뒤에서 만날 수 있는 막힘. 화면은 종류마다 정해진 안내를 보여 준다(problemMessage).
 * busy, too_soon, budget, unavailable, invalid, failed 는 워커가 준 문구를 그대로 쓴다.
 */
export type ChatProblem =
  | { kind: "anonymous" }
  | { kind: "disabled" }
  | { kind: "consent" }
  | { kind: "revoked" }
  | { kind: "expired" }
  | { kind: "exhausted" }
  | { kind: "budget"; message: string }
  | { kind: "busy"; message: string }
  | { kind: "too_soon"; message: string }
  | { kind: "unavailable"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "failed"; message: string };

export type StatusResult = { ok: true; status: ChatStatus } | { ok: false; problem: ChatProblem };

export const ANONYMOUS_NOTICE = "자유 질문은 초대 링크가 있어야 합니다";
export const DISABLED_NOTICE = "자유 질문은 아직 열리지 않았습니다. 검색과 미리 쓴 답은 그대로 쓸 수 있습니다";
export const CONSENT_NOTICE = "자유 질문 전에 두 항목의 동의가 필요합니다";
export const REVOKED_NOTICE = "회수된 초대 링크입니다. 검색과 미리 쓴 답은 그대로 쓸 수 있습니다";
export const EXPIRED_NOTICE = "초대 링크가 만료되었습니다. 검색과 미리 쓴 답은 그대로 쓸 수 있습니다";
export const EXHAUSTED_NOTICE = "이 초대 링크로 할 수 있는 질문을 모두 쓰셨습니다. 검색과 미리 쓴 답은 그대로 쓸 수 있습니다";
export const BUDGET_NOTICE = "이번 달 채팅 예산을 다 썼습니다. 검색과 미리 쓴 답은 쓸 수 있습니다";
export const NETWORK_NOTICE = "연결하지 못했습니다. 잠시 후 다시 시도해 주세요";
export const STREAM_CUT_NOTICE = "답을 받는 중 연결이 끊어졌습니다. 질문 수는 차감되지 않았을 수 있습니다. 잠시 후 다시 시도해 주세요";
export const TOO_LONG_NOTICE = `질문은 ${MAX_QUESTION_CHARS}자 이하여야 합니다`;

/** 막힘마다 보여 줄 문구 */
export function problemMessage(problem: ChatProblem): string {
  switch (problem.kind) {
    case "anonymous":
      return ANONYMOUS_NOTICE;
    case "disabled":
      return DISABLED_NOTICE;
    case "consent":
      return CONSENT_NOTICE;
    case "revoked":
      return REVOKED_NOTICE;
    case "expired":
      return EXPIRED_NOTICE;
    case "exhausted":
      return EXHAUSTED_NOTICE;
    default:
      return problem.message;
  }
}

/** 이 막힘 뒤로는 같은 초대 링크로 다시 물어도 소용없는가. 그러면 화면은 다음 질문에서 서버를 부르지 않는다 */
export function isTerminal(problem: ChatProblem): boolean {
  return ["anonymous", "disabled", "revoked", "expired", "exhausted", "budget"].includes(problem.kind);
}

interface ErrorBody {
  error?: unknown;
  message?: unknown;
  details?: unknown;
}

async function readErrorBody(res: Response): Promise<ErrorBody> {
  try {
    const body: unknown = await res.json();
    return typeof body === "object" && body !== null ? (body as ErrorBody) : {};
  } catch {
    return {};
  }
}

/**
 * 실패한 응답을 막힘으로 바꾼다. 워커의 형식은 `{ error: 코드, message, details }` 다(app.ts 의 onError).
 * 404 는 기능 플래그가 꺼진 것이다(CHAT_ENABLED). 401 은 초대 쿠키가 없거나 깨진 것이다.
 */
export async function problemFromResponse(res: Response): Promise<ChatProblem> {
  if (res.status === 401) return { kind: "anonymous" };
  if (res.status === 404) return { kind: "disabled" };
  const body = await readErrorBody(res);
  const code = typeof body.error === "string" ? body.error : "";
  const given = typeof body.message === "string" && body.message.trim() !== "" ? body.message : "";
  const message = given || NETWORK_NOTICE;
  switch (code) {
    case "CONSENT_REQUIRED":
      return { kind: "consent" };
    // 회수되거나 만료된 초대에는 동의를 쓰지 않는다(워커 ChatConsent.recordChatConsent)
    case "INVITE_REVOKED":
      return { kind: "revoked" };
    case "INVITE_EXPIRED":
      return { kind: "expired" };
    case "RATE_LIMITED": {
      const reason = (body.details as { reason?: unknown } | undefined)?.reason;
      if (reason === "revoked" || reason === "expired" || reason === "exhausted") return { kind: reason };
      return { kind: "failed", message };
    }
    case "BUDGET_EXCEEDED":
      return { kind: "budget", message: given || BUDGET_NOTICE };
    case "CHAT_BUSY":
      return { kind: "busy", message };
    case "TOO_SOON":
      return { kind: "too_soon", message };
    case "CHAT_UNAVAILABLE":
      return { kind: "unavailable", message };
    case "VALIDATION_ERROR":
      return { kind: "invalid", message };
    default:
      return { kind: "failed", message };
  }
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** 받은 status 를 검사한다. 모양이 틀리면 null */
export function parseStatus(data: unknown): ChatStatus | null {
  if (!isRecord(data)) return null;
  const consent = data.consent;
  if (data.role !== "owner" && data.role !== "reviewer") return null;
  if (!isRecord(consent) || typeof consent.transfer !== "boolean" || typeof consent.records !== "boolean") return null;
  if (typeof data.canAsk !== "boolean") return null;
  const turns = data.turnsRemaining;
  if (turns !== null && !(typeof turns === "number" && Number.isInteger(turns) && turns >= 0)) return null;
  return {
    role: data.role,
    consent: { transfer: consent.transfer, records: consent.records },
    revoked: data.revoked === true,
    expired: data.expired === true,
    canAsk: data.canAsk,
    turnsRemaining: turns,
  };
}

async function statusFrom(res: Response, allowDisabledBody: boolean): Promise<StatusResult> {
  if (!res.ok) return { ok: false, problem: await problemFromResponse(res) };
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, problem: { kind: "failed", message: NETWORK_NOTICE } };
  }
  if (allowDisabledBody && isRecord(data) && data.enabled === false) return { ok: false, problem: { kind: "disabled" } };
  const status = parseStatus(data);
  return status ? { ok: true, status } : { ok: false, problem: { kind: "failed", message: NETWORK_NOTICE } };
}

export async function fetchChatStatus(fetchFn: FetchLike): Promise<StatusResult> {
  try {
    const res = await fetchFn("/api/chat/status", { credentials: "include" });
    return await statusFrom(res, true);
  } catch {
    return { ok: false, problem: { kind: "failed", message: NETWORK_NOTICE } };
  }
}

/** 동의를 보낸다. 고른 항목만 true 로 보낸다(두 항목은 따로 받는다, ADR-045 결정 5) */
export async function sendChatConsent(fetchFn: FetchLike, items: readonly ConsentItem[]): Promise<StatusResult> {
  try {
    const res = await fetchFn("/api/chat/consent", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ transfer: items.includes("transfer"), records: items.includes("records") }),
    });
    return await statusFrom(res, false);
  } catch {
    return { ok: false, problem: { kind: "failed", message: NETWORK_NOTICE } };
  }
}

export type BeforeAsk =
  | { type: "ask" }
  | { type: "consent" }
  | { type: "blocked"; problem: ChatProblem };

/**
 * 질문을 보내기 전의 판정. 서버에 보내도 되는 것은 "ask" 하나다.
 * 회수와 만료를 동의보다 먼저 본다. 회수된 사람에게 동의 판을 띄우면 동의를 받은 뒤에야 회수 안내가 나간다(PR #53 리뷰 M3).
 * 그다음 동의하지 않았으면 동의 판을 띄우고, 질문이 남지 않았으면 서버를 부르지 않고 안내한다.
 */
export function decideBeforeAsk(result: StatusResult): BeforeAsk {
  if (!result.ok) return { type: "blocked", problem: result.problem };
  const { status } = result;
  if (status.role === "owner") return { type: "ask" };
  if (status.revoked) return { type: "blocked", problem: { kind: "revoked" } };
  if (status.expired) return { type: "blocked", problem: { kind: "expired" } };
  if (!status.consent.transfer || !status.consent.records) return { type: "consent" };
  // 동의했는데 물을 수 없다: 회수 표시가 없는 옛 워커의 응답이다. 회수로 본다
  if (!status.canAsk) return { type: "blocked", problem: { kind: "revoked" } };
  if (status.turnsRemaining !== null && status.turnsRemaining <= 0) {
    return { type: "blocked", problem: { kind: "exhausted" } };
  }
  return { type: "ask" };
}

/**
 * 선택 첨부(조각 6)를 켜도 되는가(2026-12-04 소유자 결정). 채팅이 켜져 있고(status 가 enabled) 초대 쿠키가 유효해
 * 상태를 받았으며, 회수, 만료, 질문 소진이 아닐 때만 켠다. owner 는 켠다. 동의는 묻지 않는다(첨부한 뒤 질문할 때 판이 뜬다).
 * 익명(401), 꺼짐, 그 밖의 실패는 끈다
 */
export function attachAllowed(result: StatusResult): boolean {
  if (!result.ok) return false;
  const { status } = result;
  if (status.role === "owner") return true;
  if (status.revoked || status.expired) return false;
  // 동의했는데 물을 수 없다: 회수로 본다(decideBeforeAsk 와 같다)
  if (status.consent.transfer && status.consent.records && !status.canAsk) return false;
  return status.turnsRemaining === null || status.turnsRemaining > 0;
}

/** 질문 문장의 화면 쪽 검사. 서버도 같은 규칙으로 막는다(ChatLimits.checkQuestion) */
export function questionProblem(question: string): ChatProblem | null {
  const text = question.trim();
  if (text === "") return { kind: "invalid", message: "질문이 필요합니다" };
  if ([...text].length > MAX_QUESTION_CHARS) return { kind: "invalid", message: TOO_LONG_NOTICE };
  return null;
}

// ─────────────────────────────────────────────────────────────
// 답의 검사
// ─────────────────────────────────────────────────────────────

const isString = (x: unknown): x is string => typeof x === "string";
const isInline = (x: unknown) =>
  isRecord(x) && ((x.t === "text" && isString(x.v)) || (x.t === "cite" && Number.isInteger(x.n)));
const isSource = (x: unknown) =>
  isRecord(x) &&
  Number.isInteger(x.n) &&
  isString(x.kind) &&
  isString(x.title) &&
  isString(x.url) &&
  isString(x.pid) &&
  isString(x.sectionTitle) &&
  Array.isArray(x.paragraphs) &&
  x.paragraphs.every((p) => isRecord(p) && isString(p.id) && isString(p.text));

/** 부품 하나의 모양 검사. 그리는 코드가 기대는 필드만 본다. 틀린 부품 하나가 채팅바를 죽이지 않게 한다 */
export function isRenderablePart(p: unknown): p is ChatPart {
  if (!isRecord(p)) return false;
  switch (p.kind) {
    case "text":
      return Array.isArray(p.blocks) && p.blocks.every((b) => Array.isArray(b) && b.every(isInline));
    case "sources":
      return Array.isArray(p.sources) && p.sources.every(isSource);
    case "projectCard":
      return isString(p.title) && isString(p.url) && (p.summary === undefined || isString(p.summary));
    case "reportCard":
      return Array.isArray(p.items) && p.items.every((i) => isRecord(i) && isString(i.label) && isString(i.text));
    case "notice":
      return isString(p.text);
    case "suggestions":
      return Array.isArray(p.items) && p.items.every((i) => isRecord(i) && isString(i.id) && isString(i.question));
    default:
      return false;
  }
}

/**
 * 받은 답을 검사한다. 판(v)이 다르거나 부품 목록이 아니면 null 이다(배포 사이에 열어 둔 탭이 새 모양을 옛 코드로
 * 읽다 죽지 않게). 모르는 부품과 모양이 틀린 부품은 버린다. 링크는 그릴 때 한 번 더 거른다(isInternalPath).
 */
export function parseChatAnswer(data: unknown): ChatAnswer | null {
  if (!isRecord(data) || data.v !== 1 || typeof data.answered !== "boolean" || !Array.isArray(data.parts)) return null;
  return { v: 1, answered: data.answered, parts: data.parts.filter(isRenderablePart) };
}

/** 지난 대화로 보낼 답의 글자. 글 부품의 글자만 잇는다(인용 번호는 뺀다) */
export function answerPlainText(answer: ChatAnswer): string {
  return answer.parts
    .flatMap((part) =>
      part.kind === "text"
        ? part.blocks.map((block) => block.map((inline) => (inline.t === "text" ? inline.v : "")).join(""))
        : [],
    )
    .join("\n\n")
    .trim();
}

// ─────────────────────────────────────────────────────────────
// 질문과 SSE
// ─────────────────────────────────────────────────────────────

export type AskOutcome =
  | { ok: true; answer: ChatAnswer; turnsRemaining: number | null }
  | { ok: false; problem: ChatProblem };

function headerTurns(res: Response): number | null {
  const raw = res.headers.get("x-turns-remaining");
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
}

/**
 * 질문 하나를 보내고 답을 받는다.
 *
 * SSE 계약(워커 sse.ts 의 chatStreamResponse): `text` 는 검증 전 글자라 흘려 그리기만 하고, 끝의 `answer` 가 오면
 * 흘린 글자를 그것으로 바꾼다. `answer` 대신 `error` 가 오거나 그 전에 끊기면 흘린 글자는 버린다.
 * onText 는 흘린 글자 조각을 받는다. 돌려준 결과가 실패면 화면은 흘린 글자를 지운다.
 */
export async function askChat(input: {
  fetchFn: FetchLike;
  question: string;
  history: readonly HistoryTurn[];
  /** 글에서 고른 부분(조각 6). 위치만 담는다 */
  selection?: SelectionPayload;
  onText: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<AskOutcome> {
  let res: Response;
  try {
    res = await input.fetchFn("/api/chat/ask", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question: input.question,
        history: input.history,
        // 위치만 다시 담는다. 넘겨받은 값에 다른 필드가 섞여 있어도 보내지 않는다
        ...(input.selection
          ? {
              selection: {
                doc: input.selection.doc,
                paragraphs: input.selection.paragraphs.map(({ id, start, end }) => ({ id, start, end })),
              },
            }
          : {}),
      }),
      signal: input.signal,
    });
  } catch {
    return { ok: false, problem: { kind: "failed", message: NETWORK_NOTICE } };
  }
  if (!res.ok) return { ok: false, problem: await problemFromResponse(res) };
  if (!res.body) return { ok: false, problem: { kind: "failed", message: STREAM_CUT_NOTICE } };

  const fallbackTurns = headerTurns(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const line = buffer.slice(0, sep).trim();
        buffer = buffer.slice(sep + 2);
        if (!line.startsWith("data:")) continue;
        let frame: unknown;
        try {
          frame = JSON.parse(line.slice(5).trim());
        } catch {
          continue;
        }
        if (!isRecord(frame)) continue;
        if (frame.type === "text" && typeof frame.text === "string") {
          input.onText(frame.text);
        } else if (frame.type === "answer") {
          const answer = parseChatAnswer(frame.answer);
          if (!answer) return { ok: false, problem: { kind: "failed", message: STREAM_CUT_NOTICE } };
          const turns = frame.turnsRemaining;
          const turnsRemaining =
            typeof turns === "number" && Number.isInteger(turns) && turns >= 0 ? turns : turns === null ? null : fallbackTurns;
          return { ok: true, answer, turnsRemaining };
        } else if (frame.type === "error") {
          const message = typeof frame.message === "string" && frame.message !== "" ? frame.message : STREAM_CUT_NOTICE;
          return { ok: false, problem: { kind: "failed", message } };
        }
      }
    }
  } catch {
    return { ok: false, problem: { kind: "failed", message: STREAM_CUT_NOTICE } };
  } finally {
    try {
      await reader.cancel();
    } catch {
      // 이미 닫혔다
    }
  }
  return { ok: false, problem: { kind: "failed", message: STREAM_CUT_NOTICE } };
}
