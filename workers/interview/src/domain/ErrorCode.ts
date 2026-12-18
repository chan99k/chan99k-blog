/**
 * 면접 시스템이 바깥으로 내보내는 실패 사유의 어휘.
 *
 * 서버가 던지는 코드와 화면이 보여주는 문구를 잇는 계약이라 도메인에 둔다.
 * 이전에 클라이언트가 `RATE_LIMIT`을 처리했는데 서버는 `RATE_LIMITED`를 보내
 * 그 분기가 영영 죽어 있었다 — 두 쪽이 각자 문자열을 적으면 그 어긋남은
 * 타입으로 드러나지 않고 사용자가 잘못된 안내를 보고 나서야 알려진다.
 *
 * 여기에 코드를 추가하면 화면의 문구 매핑이 컴파일 에러로 빠짐을 알려준다.
 */
export const INTERVIEW_ERROR_CODES = [
  "VALIDATION_ERROR",
  "INVALID_KEY",
  "ACCESS_REQUIRED",
  "ACCESS_FORBIDDEN",
  "INVALID_INVITE",
  "INVITE_EXPIRED",
  "INVITE_REVOKED",
  "RATE_LIMITED",
  "TOKEN_LIMIT",
  "BUDGET_EXCEEDED",
  "SESSION_NOT_FOUND",
  "SESSION_FORBIDDEN",
  "SESSION_ENDED",
  "CLAUDE_API_ERROR",
  "CORPUS_READ_ERROR",
  "DRILL_NOT_FOUND",
  "DRILL_NOT_OPEN",
  "RECORD_NOT_FOUND",
  "RECORD_UNREADABLE",
  "TRANSCRIPT_GONE",
  "CANDIDATES_EXIST",
  "CLASSIFY_IN_PROGRESS",
  "CLASSIFIER_UNREADABLE",
  "CANDIDATE_NOT_FOUND",
  "CANDIDATE_DECIDED",
  "EXPRESSION_NOT_FOUND",
  "FAQ_EXISTS",
  "CONSENT_REQUIRED",
  "TOO_SOON",
  "CHAT_BUSY",
  "CHAT_UNAVAILABLE",
  "INVITE_NOT_FOUND",
  "INVITE_STATE_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const;

export type InterviewErrorCode = (typeof INTERVIEW_ERROR_CODES)[number];

export function isInterviewErrorCode(value: string): value is InterviewErrorCode {
  return (INTERVIEW_ERROR_CODES as readonly string[]).includes(value);
}
