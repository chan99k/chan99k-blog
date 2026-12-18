import type { InterviewErrorCode } from "@interview-domain/ErrorCode";

/**
 * 면접 워커 API 클라이언트. 블로그와 워커가 같은 오리진이라 BASE는 비어 있고
 * CORS·preflight 배선이 없다.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface StartedSession {
  sessionId: string;
  /** 서버가 확정한 첫 질문. 화면의 첫 대화 이력은 이 값이어야 한다. */
  messages: ChatMessage[];
}

export async function throwFromResponse(res: Response): Promise<never> {
  let code = "INTERNAL_ERROR";
  let message = `요청 실패 (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (body.error) code = body.error;
    if (body.message) message = body.message;
  } catch {
    // JSON이 아님 — 기본 메시지 유지
  }
  throw new ApiError(code, res.status, message);
}

/**
 * 초대 링크 검증. 성공하면 서버가 세션 쿠키를 심는다(HttpOnly라 여기선 못 읽는다).
 * turnsRemaining 은 이번 방문의 첫 답변 전 남은 횟수다. 모양이 다르면 null(모름). 서버가 초대 링크 상태를 읽지 못해
 * 쓴 턴 수를 모를 때도 null 을 보낸다(C9K-501). 화면은 이 값을 남은 횟수로 단정하지 않는다(채팅바는 /api/chat/status 의 값을 쓴다).
 */
export async function verifyInvite(
  invite: string,
): Promise<{ company: string; turnsRemaining: number | null }> {
  const res = await fetch("/api/invite/verify", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invite }),
  });
  if (!res.ok) return throwFromResponse(res);
  const body = (await res.json()) as { company: string; turnsRemaining?: unknown };
  // JSON 숫자를 헤더와 같은 규칙으로 거른다. String(-1), String(1.5) 는 정수 모양이 아니라 null 이 된다.
  const raw = body.turnsRemaining;
  return {
    company: body.company,
    turnsRemaining: parseTurnsRemaining(typeof raw === "number" ? String(raw) : null),
  };
}

/**
 * 면접 API 는 owner 전용이다(ADR-045 결정 1). 초대 링크로 받은 쿠키로는 403 이 온다.
 * 경로를 한곳에 둔다. 예전 경로(/api/interview/*)는 워커에서 사라졌다.
 */
const INTERVIEW_API = "/api/admin/interview";

/**
 * 지금 쿠키로 면접을 할 수 있는가. 화면이 열릴 때 한 번 묻는다. 답을 다 쓴 뒤에야 401 을
 * 보면 로그인하러 가는 사이 쓴 글을 잃는다. 401(쿠키 없음, 만료)과 403(owner 아님)은
 * false, 그 밖의 실패는 던진다. 서버가 잠깐 안 될 때 로그인 화면을 띄우면 틀린 안내다.
 */
export async function checkOwnerAccess(): Promise<boolean> {
  const res = await fetch(`${INTERVIEW_API}/access`, { credentials: "include" });
  if (res.ok) return true;
  if (res.status === 401 || res.status === 403) return false;
  return throwFromResponse(res);
}

/** 질문 텍스트가 아니라 id만 보낸다 — 서버가 자기 도메인에서 다시 확정한다. */
export async function createSession(questionId?: string): Promise<StartedSession> {
  const res = await fetch(`${INTERVIEW_API}/sessions`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ questionId }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/**
 * 상류 실패 시 재시도 횟수. 최초 1회 + 8회 = 9회.
 *
 * 왜 재시도가 브라우저에 있는가: 실패의 원인은 요청이 Anthropic이 지원하지 않는 지역
 * (HKG)을 거쳐 나가는 것이고, 경유지는 워커 호출 단위로 정해진다. 워커 안에서 다시
 * 부르면 같은 곳으로 나가므로(2026-08-31 실측 27/27) 소용이 없다. 새 HTTP 요청만이
 * 경유지를 다시 뽑는다.
 *
 * 이 재시도를 쓰는 경로는 owner 전용이라 턴을 계량하지 않는다. 계량되는 경로(초대 채팅)에 붙이려면
 * 서버의 실패 턴 환불(ADR-041, 워커의 InviteTurn)이 짝으로 있어야 한다. 없으면 턴을 9배로 태운다.
 */
const UPSTREAM_RETRIES = 8;
const RETRY_DELAY_MS = 400;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 경유지를 다시 뽑으면 풀릴 수 있는 실패인가. 그 외에는 다시 보내도 같은 답이 온다. */
const isTransientUpstream = (e: unknown) =>
  e instanceof ApiError && e.code === "CLAUDE_API_ERROR";

export interface SendOptions {
  /** 재시도에 들어갈 때마다 불린다. 화면이 멈춘 것처럼 보이지 않게 하는 용도 */
  onRetry?: (attempt: number, total: number) => void;
}

/**
 * 모델을 부르는 POST 한 번을 상류 실패에 한해 다시 보낸다. 면접과 오늘의 질문이 같이 쓴다.
 * 둘 다 owner 전용이라 계량되지 않아, 재시도가 턴을 태우지 않는다.
 */
export async function withUpstreamRetry(
  url: string,
  content: string,
  options: SendOptions = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content }),
      });
      // await가 빠지면 거부된 Promise가 그대로 반환돼 아래 catch를 지나친다.
      // 2026-08-31부터 09-28까지 재시도가 한 번도 돌지 않은 원인이다
      if (!res.ok) return await throwFromResponse(res);
      return res;
    } catch (e) {
      if (attempt >= UPSTREAM_RETRIES || !isTransientUpstream(e)) throw e;
      options.onRetry?.(attempt + 1, UPSTREAM_RETRIES);
      await sleep(RETRY_DELAY_MS);
    }
  }
}

export async function sendMessage(
  sessionId: string,
  content: string,
  options: SendOptions = {},
): Promise<Response> {
  return withUpstreamRetry(`${INTERVIEW_API}/sessions/${sessionId}/messages`, content, options);
}

/**
 * 남은 답변 횟수 문자열을 숫자로 읽는다. 0 이상 정수만 받고, 없거나 모양이 다르면 null(모름).
 * 답변 응답 헤더 x-turns-remaining, 탭 저장분, 초대 검증 응답이 같은 규칙을 쓴다.
 */
export function parseTurnsRemaining(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * 실패 사유 → 화면 문구.
 *
 * Record<InterviewErrorCode, string>이라 워커 도메인에 코드가 하나 추가되면
 * 여기가 컴파일 에러로 빠짐을 알린다. 서버·클라이언트가 각자 문자열을 적던
 * 시절에 `RATE_LIMIT`(클라)과 `RATE_LIMITED`(서버)가 어긋나 분기 하나가
 * 죽어 있었고, 그건 타입으로 드러나지 않았다.
 */
/**
 * 인증이 없어 모델 호출까지 가지 못한 경우 — 유일하게 에러가 아닌 안내로 다룰 경로다.
 * 이 문구가 나오는 API(면접, 오늘의 질문)는 모두 owner 전용이다.
 */
const UNAUTHORIZED = "소유자 로그인이 필요합니다. 로그인한 뒤 다시 보내 주세요.";

const MESSAGES: Record<InterviewErrorCode, string> = {
  VALIDATION_ERROR: "입력을 확인해 주세요.",
  INVALID_KEY: UNAUTHORIZED,
  ACCESS_REQUIRED: UNAUTHORIZED,
  ACCESS_FORBIDDEN: "이 계정으로는 이용할 수 없습니다.",
  INVALID_INVITE: "초대 링크가 올바르지 않습니다. 이력서의 링크를 다시 확인해 주세요.",
  INVITE_EXPIRED: "초대 링크가 만료되었습니다. 필요하시면 다시 요청해 주세요.",
  INVITE_REVOKED: "회수된 초대 링크입니다.",
  RATE_LIMITED: "체험 가능한 답변을 모두 사용했습니다.",
  TOKEN_LIMIT: "입력이 너무 깁니다. 더 짧게 작성해 주세요.",
  BUDGET_EXCEEDED: "이번 달 이용량이 모두 소진되었습니다. 다음 달에 다시 시도해 주세요.",
  SESSION_NOT_FOUND: "면접 세션이 만료되었습니다. 새로 시작해 주세요.",
  SESSION_FORBIDDEN: "이 세션에 접근할 수 없습니다. 새로 시작해 주세요.",
  SESSION_ENDED: "이미 마무리된 면접입니다. 더 답변할 수 없습니다.",
  // NOTE 임시 문구. 상류(Anthropic)가 이 서비스의 egress 지역을 차단해 모델 호출이
  // 막혀 있다(ADR-041). "잠시 후 다시" 는 사실이 아니게 됐다 - 재시도 9회가 전부
  // 같은 경유지로 나가므로 다시 눌러도 같은 결과다. 경로를 옮겨 복구하면
  // 원래 문구로 되돌린다.
  CLAUDE_API_ERROR:
    "AI 면접 기능이 현재 중단돼 있습니다. 이 서비스가 올라가 있는 Cloudflare가 요청을 홍콩 리전으로 내보내는데, Anthropic이 해당 지역을 차단하면서 모델 호출이 막혔습니다. 호출 경로를 옮기는 작업을 진행 중입니다.",
  CORPUS_READ_ERROR: "면접 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  DRILL_NOT_FOUND: "오늘의 질문을 찾지 못했습니다. 알림 링크로 다시 들어와 주세요.",
  DRILL_NOT_OPEN: "오늘의 질문은 이미 끝났습니다. 내일 다시 만나요.",
  RECORD_NOT_FOUND: "면접 기록을 찾지 못했습니다.",
  RECORD_UNREADABLE: "저장된 면접 기록이 손상돼 읽지 못했습니다.",
  TRANSCRIPT_GONE: "대화 원문이 지워진 면접이라 표현 후보를 뽑을 수 없습니다.",
  CANDIDATES_EXIST: "이 면접은 이미 표현 후보를 뽑았습니다. 목록을 새로 고쳐 주세요.",
  CLASSIFY_IN_PROGRESS: "이 면접의 후보를 뽑는 중입니다. 잠시 뒤 목록을 새로 고쳐 주세요.",
  CLASSIFIER_UNREADABLE: "모델의 답을 읽지 못했습니다. 저장하지 않았으니 다시 시도할 수 있습니다.",
  CANDIDATE_NOT_FOUND: "표현 후보를 찾지 못했습니다. 목록을 새로 고쳐 주세요.",
  CANDIDATE_DECIDED: "이미 승인했거나 버린 후보입니다. 목록을 새로 고쳐 주세요.",
  EXPRESSION_NOT_FOUND: "승인한 표현 파일을 찾지 못했습니다. 목록을 새로 고쳐 주세요.",
  FAQ_EXISTS: "같은 slug 의 FAQ 파일이 이미 있습니다. 다른 slug 를 쓰세요.",
  CONSENT_REQUIRED: "자유 질문 전에 안내 판의 두 항목에 동의해 주세요. 검색과 미리 쓴 답은 동의 없이 쓸 수 있습니다.",
  TOO_SOON: "질문은 5초에 한 번 보낼 수 있습니다. 잠시 뒤에 다시 보내 주세요.",
  CHAT_BUSY: "앞의 질문에 답하는 중입니다. 답이 끝난 뒤에 보내 주세요.",
  CHAT_UNAVAILABLE: "답에 쓸 공개 자료가 아직 없습니다. 검색과 미리 쓴 답은 쓸 수 있습니다.",
  INVITE_NOT_FOUND: "그 초대 링크의 레코드가 없습니다.",
  INVITE_STATE_UNAVAILABLE: "초대 링크 상태를 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  INTERNAL_ERROR: "오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
};

export function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return "전송 중 오류가 발생했습니다.";
  return MESSAGES[error.code as InterviewErrorCode] ?? error.message ?? MESSAGES.INTERNAL_ERROR;
}

/**
 * owner 로그인으로 풀리는 실패인가. 쿠키가 없거나 만료됐거나(401), 초대 링크의 쿠키처럼
 * owner 가 아닌 쿠키다(403). 화면은 문구와 함께 로그인 링크를 보여 준다.
 */
export function needsOwnerLogin(error: unknown): boolean {
  return isUnauthorized(error) || (error instanceof ApiError && error.code === "ACCESS_FORBIDDEN");
}

/** 인증 부재로 막힌 것인지 — 화면에서 에러가 아니라 안내로 다뤄야 한다. */
export function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "INVALID_KEY" || error.code === "ACCESS_REQUIRED")
  );
}
