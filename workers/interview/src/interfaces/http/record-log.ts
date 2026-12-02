/**
 * 세션 기록을 남기지 못했을 때의 로그 한 줄. 화면에는 `recorded: false` 만 가므로
 * 이 줄이 운영에서 원인을 볼 유일한 자리다.
 *
 * 오류의 문구는 싣지 않는다. 문구에는 저장소 키(주체의 주소가 들어 있다)나 대화의
 * 글자가 섞일 수 있고, 가리는 방식은 인코딩이나 대소문자가 다른 모양을 놓친다.
 * 남기는 것은 어느 단계에서 실패했는지와 오류의 종류뿐이다. 종류도 정해진 모양
 * (영문자와 숫자, 40자까지)일 때만 싣고 아니면 "other" 로 적는다. 줄바꿈이 섞여 로그
 * 줄이 갈리는 일도 그래서 없다.
 */
const SAFE = /^[A-Za-z][A-Za-z0-9]{0,39}$/;

function safeWord(value: unknown): string {
  return typeof value === "string" && SAFE.test(value) ? value : "other";
}

/** 로그에 실을 오류의 종류. Error 가 아니면 "other" 다 */
export function failureKind(cause: unknown): string {
  return cause instanceof Error ? safeWord(cause.name) : "other";
}

export function recordFailureLine(failure: { stage: string; cause: unknown }): string {
  return `[history] record failed stage=${safeWord(failure.stage)} kind=${failureKind(failure.cause)}`;
}

export function logRecordFailure(failure: { stage: string; cause: unknown }): void {
  console.error(recordFailureLine(failure));
}
