import { AppError } from "../../errors";

/**
 * 오류를 로그에 남길 때 쓰는 안전한 낱말. 오류의 문구는 싣지 않는다.
 *
 * 문구에는 저장소 키(주체의 주소가 들어 있다, 예: session:owner:{이메일}:{id})나 대화의
 * 글자가 섞일 수 있고, 가리는 방식은 인코딩이나 대소문자가 다른 모양을 놓친다. 남기는 것은
 * 오류의 종류(name)처럼 정해진 모양(영문자로 시작하는 영문자와 숫자, 40자까지)의 낱말뿐이고,
 * 그 모양이 아니면 "other" 로 적는다. 줄바꿈이 섞여 로그 줄이 갈리는 일도 그래서 없다.
 *
 * 실제 Workers KV 가 던지는 문구에 키가 들어가는지는 확인하지 못했다(2026-12-03). 로컬
 * 런타임(workerd)이 직접 만드는 KV 문구는 "KV {method} failed: 414 UTF-8 encoded length of N
 * exceeds key length limit…" 처럼 키 대신 길이를 싣는다. 그 밖의 실패는 상류 응답의 상태 문구를
 * 붙이는데, 운영 KV 서비스가 무엇을 돌려주는지는 문서에서 찾지 못했다. 들어간다고 보고 싣지 않는다.
 */
const SAFE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

export function safeWord(value: unknown): string {
  return typeof value === "string" && SAFE.test(value) ? value : "other";
}

/** 로그에 실을 오류의 종류. Error 가 아니면 "other" 다 */
export function failureKind(cause: unknown): string {
  return cause instanceof Error ? safeWord(cause.name) : "other";
}

/**
 * AppError 의 code 모양. 소스에 박힌 상수(CORPUS_READ_ERROR 등)라 안전하지만, 생성자가 문자열을
 * 받으므로 모양을 한 번 더 본다. safeWord 는 밑줄을 받지 않아 따로 둔다
 */
const CODE = /^[A-Z][A-Z0-9_]{0,39}$/;

/**
 * 로그에 실을 오류의 낱말들. 종류(kind)와, AppError 이면 그 code 다. 종류만으로는 정보가 없는
 * 경우가 있다: drill cron 의 실패가 kind=AppError 로만 찍혀 발행글 0편(CORPUS_READ_ERROR)과
 * 다른 실패가 갈리지 않았다. 실제 workerd 의 KV 오류는 name 이 "Error" 다
 */
export function failureFields(cause: unknown): string {
  const kind = `kind=${failureKind(cause)}`;
  if (!(cause instanceof AppError)) return kind;
  return `${kind} code=${typeof cause.code === "string" && CODE.test(cause.code) ? cause.code : "other"}`;
}

/**
 * 라우트의 모양. Hono 가 등록할 때의 경로(`/api/admin/interview/history/:sessionId`)라서
 * 요청의 실제 값(세션 id 등)이 들어 있지 않다. 그래도 정해진 글자만 받는다
 */
const ROUTE = /^\/[A-Za-z0-9/:*_.-]{0,200}$/;

/**
 * 등록 경로에는 세션 id 가 들어갈 수 없다(C9K-450). 실수로 실제 값이 들어와도 UUID 모양이면 싣지 않는다.
 *
 * record-log.ts 의 SESSION_ID 와 일부러 다르다(C9K-452). 이쪽은 문자열 안에서 UUID 를 *찾아* 거르는 거부
 * 패턴이라 앵커가 없고 대소문자를 가리지 않는다. 놓치면 값이 로그에 나가므로 넓게 잡는 쪽이 안전하다.
 * 저쪽은 값 하나가 서버가 만든 UUID 인지 *판별*해 허용하는 패턴이라 앵커가 있고 소문자만 받는다. 합치면
 * 앵커를 붙인 쪽은 경로 속 UUID 를 못 찾고, 뗀 쪽은 "id 뒤에 글자가 붙은 값"까지 허용한다
 */
const UUID_SHAPE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function safeRoute(value: unknown): string {
  return typeof value === "string" && ROUTE.test(value) && !UUID_SHAPE.test(value) ? value : "other";
}

/**
 * 요청이 어느 단계에서 실패했는가. 라우트의 모양만으로는 갈리지 않는 경우가 있어 싣는다.
 * 전역 미들웨어와 fallback 은 둘 다 `/*` 이고, 한도 미들웨어는 핸들러와 같은 라우트에 붙는다.
 * - setup: 전역 미들웨어(어댑터 고르기)
 * - auth: 인증과 owner 확인
 * - limit: 턴 한도 판정과 환불
 * - handler: 라우트 핸들러
 * - fallback: /api 밖의 요청을 넘기는 곳(정적 자산)
 * - entry: Hono 가 다시 던진 값을 엔트리가 받았다(Error 가 아닌 값). 라우트는 모른다
 */
export type Stage = "setup" | "auth" | "limit" | "handler" | "fallback" | "entry";

export interface FailureAt {
  method: string;
  route: string;
  stage: string;
}

/** 처리되지 않은 오류의 로그 한 줄. 종류, 메서드, 라우트의 모양, 단계만 싣는다 */
export function unhandledLine(err: unknown, at: FailureAt): string {
  return (
    `[unhandled] ${failureFields(err)} method=${safeWord(at.method)} route=${safeRoute(at.route)}` +
    ` stage=${safeWord(at.stage)}`
  );
}

export function logUnhandled(err: unknown, at: FailureAt): void {
  console.error(unhandledLine(err, at));
}
