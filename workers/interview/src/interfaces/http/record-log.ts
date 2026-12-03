import { failureFields, failureKind, safeWord } from "./error-log";

/**
 * 세션 기록을 남기지 못했을 때의 로그 한 줄. 화면에는 `recorded: false` 만 가므로
 * 이 줄이 운영에서 원인을 볼 유일한 자리다.
 *
 * 오류의 문구는 싣지 않고 어느 단계에서 실패했는지와 오류의 종류(AppError 이면 code 도)만 남긴다. 이유는
 * error-log.ts 의 safeWord 에 적었다.
 */
export { failureKind };

export function recordFailureLine(failure: { stage: string; cause: unknown }): string {
  return `[history] record failed stage=${safeWord(failure.stage)} ${failureFields(failure.cause)}`;
}

export function logRecordFailure(failure: { stage: string; cause: unknown }): void {
  console.error(recordFailureLine(failure));
}

/** 값 하나가 서버가 만든 세션 id(소문자 UUID)인지 판별한다. error-log.ts 의 UUID_SHAPE(문자열 안에서 찾기)와 다른 이유는 거기에 적었다(C9K-452) */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 한 줄에 싣는 세션 id 의 수. 나머지는 건수만 남긴다 */
const LOGGED_IDS = 10;

/**
 * 목록에서 빠진 기록을 로그 한 줄로 만든다. 빠진 것이 없으면 null 이다.
 * 싣는 것은 건수, 이유별 건수, 세션 id 몇 개다. 주체의 주소와 기록의 내용은 싣지 않는다.
 * 세션 id 는 서버가 만든 UUID 모양일 때만 싣는다. 키에서 잘라 온 글자를 그대로 찍지 않는다.
 */
export function listSkippedLine(skipped: readonly { sessionId: string; reason: string }[]): string | null {
  if (skipped.length === 0) return null;
  const byReason = new Map<string, number>();
  for (const item of skipped) {
    const reason = safeWord(item.reason);
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
  }
  const reasons = [...byReason].sort(([a], [b]) => a.localeCompare(b)).map(([r, n]) => `${r}:${n}`).join(",");
  const ids = skipped
    .slice(0, LOGGED_IDS)
    .map((item) => (SESSION_ID.test(item.sessionId) ? item.sessionId : "other"))
    .join(",");
  return `[history] list skipped count=${skipped.length} reasons=${reasons} ids=${ids}`;
}

export function logListSkipped(skipped: readonly { sessionId: string; reason: string }[]): void {
  const line = listSkippedLine(skipped);
  if (line !== null) console.error(line);
}

/** 상세에서 읽지 못한 구획을 로그 한 줄로 만든다. 없으면 null 이다. 세션 id 는 라우트가 검증한 값이다 */
export function unreadableSectionsLine(sessionId: string, sections: readonly string[]): string | null {
  if (sections.length === 0) return null;
  const id = SESSION_ID.test(sessionId) ? sessionId : "other";
  return `[history] unreadable session=${id} sections=${sections.map(safeWord).join(",")}`;
}

export function logUnreadableSections(sessionId: string, sections: readonly string[]): void {
  const line = unreadableSectionsLine(sessionId, sections);
  if (line !== null) console.error(line);
}

/**
 * 상세를 열었는데 기록 본문이 손상돼 있었다. 화면에는 RECORD_UNREADABLE 이 가고 지우기를 권한다.
 * 예전에는 처리되지 않은 오류의 줄(kind=CorruptRecordError)로 남았다. 세션 id 와 주체는 싣지 않는다
 */
export const UNREADABLE_RECORD_LINE = "[history] record unreadable";

export function logUnreadableRecord(): void {
  console.error(UNREADABLE_RECORD_LINE);
}

/** 상세에서 저장소의 실패로 내주지 못한 구획의 로그. 손상(unreadable)과 줄을 달리해 가른다 */
export function unavailableSectionsLine(sessionId: string, sections: readonly string[]): string | null {
  if (sections.length === 0) return null;
  const id = SESSION_ID.test(sessionId) ? sessionId : "other";
  return `[history] unavailable session=${id} sections=${sections.map(safeWord).join(",")}`;
}

export function logUnavailableSections(sessionId: string, sections: readonly string[]): void {
  const line = unavailableSectionsLine(sessionId, sections);
  if (line !== null) console.error(line);
}

/**
 * 손상된 기록을 치우다 남은 것의 로그 한 줄. 화면에는 500 과 코드만 가므로 무엇이 남았는지는
 * 여기서만 볼 수 있다. 세션 id 는 UUID 모양일 때만 싣고, 주체와 내용은 싣지 않는다.
 */
export function incompleteDeleteLine(sessionId: string, remaining: readonly string[]): string {
  const id = SESSION_ID.test(sessionId) ? sessionId : "other";
  return `[history] delete incomplete session=${id} remaining=${remaining.map(safeWord).join(",")}`;
}

export function logIncompleteDelete(sessionId: string, remaining: readonly string[]): void {
  console.error(incompleteDeleteLine(sessionId, remaining));
}

/**
 * 지우기에서 기록을 고친 뒤 후보 문서를 한 번 더 지우다 실패했다(C9K-438). 지우기는 성공으로
 * 답하므로 이 줄이 유일한 흔적이다. 실패의 종류만 싣는다. 세션 id, 주체, 문구는 싣지 않는다.
 * 남은 문서가 있으면 다시 보기가 "남은 후보 치우기"로 알린다
 */
export function candidatesRetryFailedLine(cause: unknown): string {
  return `[history] delete candidates retry failed ${failureFields(cause)}`;
}

export function logCandidatesRetryFailed(cause: unknown): void {
  console.error(candidatesRetryFailedLine(cause));
}

/**
 * 표현 후보를 뽑은 결과의 로그 한 줄. 받은 후보와 버린 항목의 수, 입력을 잘랐는지만 싣는다.
 * 후보의 글자, 답변의 글자, 주체의 주소는 싣지 않는다. 버린 수가 자주 크면 모델이 근거를 지어내고
 * 있다는 신호라서 남긴다.
 */
export function classifiedLine(
  sessionId: string,
  result: { candidates: readonly unknown[]; dropped: number; truncated: boolean; calledModel: boolean },
): string {
  const id = SESSION_ID.test(sessionId) ? sessionId : "other";
  return (
    `[review] classified session=${id} kept=${result.candidates.length} dropped=${result.dropped}` +
    ` truncated=${result.truncated} model=${result.calledModel}`
  );
}

export function logClassified(
  sessionId: string,
  result: { candidates: readonly unknown[]; dropped: number; truncated: boolean; calledModel: boolean },
): void {
  console.log(classifiedLine(sessionId, result));
}

/** 승인 목록에서 읽지 못해 뺀 후보 문서. 모양은 세션 기록 목록의 줄과 같고 머리만 다르다 */
export function reviewSkippedLine(skipped: readonly { sessionId: string; reason: string }[]): string | null {
  const line = listSkippedLine(skipped);
  return line === null ? null : line.replace("[history] list skipped", "[review] list skipped");
}

export function logReviewSkipped(skipped: readonly { sessionId: string; reason: string }[]): void {
  const line = reviewSkippedLine(skipped);
  if (line !== null) console.error(line);
}

/**
 * 분류기의 답을 읽지 못했다(502 CLASSIFIER_UNREADABLE). 고정된 분류(empty, noArray, badJson)만 싣는다.
 * 세션 id 는 싣지 않는다. 처리되지 않은 오류의 로그가 실제 세션 id 를 싣지 않는 것과 같은 계약이다.
 * 같은 세션을 다시 눌러 생긴 줄인지는 이 줄로 가를 수 없다. 모델의 글자와 주체도 싣지 않는다
 */
export function classifierUnreadableLine(reason: string): string {
  return `[review] classifier unreadable reason=${safeWord(reason)}`;
}

export function logClassifierUnreadable(reason: string): void {
  console.error(classifierUnreadableLine(reason));
}
