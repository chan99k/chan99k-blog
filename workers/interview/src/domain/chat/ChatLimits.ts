/**
 * 채팅 한 턴의 한도(ADR-045, C9K-432). 숫자를 여기 한곳에 둔다.
 * 턴 수 한도는 초대 레코드의 totalLimit(면접과 같은 15턴)를 그대로 쓴다. 여기에는 턴 안의 한도만 있다.
 */

/** 질문 글자 수 상한 */
export const MAX_QUESTION_CHARS = 500;
/** 모델에 함께 보내는 지난 대화의 턴 수 */
export const MAX_HISTORY_TURNS = 6;
/** 지난 대화에서 답 하나를 몇 글자까지 보내는가. 화면이 가진 답을 그대로 받으므로 자른다 */
export const MAX_HISTORY_ANSWER_CHARS = 1200;
/** 답의 출력 토큰 상한(모델 호출 한 번마다) */
export const MAX_ANSWER_TOKENS = 600;
/** 같은 초대 링크의 질문 사이 최소 간격 */
export const MIN_INTERVAL_MS = 5000;
/** 한 턴에서 모델이 섹션을 가져올 수 있는 횟수. 이 횟수를 쓰면 마지막 호출은 도구 없이 답만 낸다 */
export const MAX_TOOL_ROUNDS = 2;
/** 한 번의 도구 호출 묶음에서 가져올 수 있는 섹션 수 */
export const MAX_SECTIONS_PER_ROUND = 3;
/** 항상 붙는 묶음의 토큰 상한(업로드 때 잰다) */
export const BUNDLE_TOKEN_LIMIT = 20000;

export interface HistoryTurn {
  question: string;
  answer: string;
}

export type QuestionProblem = "empty" | "too_long";

/** 질문의 업무 규칙. 공백만 있으면 빈 질문이고, 앞뒤 공백을 뺀 길이로 잰다 */
export function checkQuestion(question: string): QuestionProblem | null {
  const trimmed = question.trim();
  if (trimmed === "") return "empty";
  if ([...trimmed].length > MAX_QUESTION_CHARS) return "too_long";
  return null;
}

/**
 * 지난 대화를 한도에 맞춘다. 마지막 MAX_HISTORY_TURNS 턴만 남기고 각 칸을 자른다.
 * 비어 있는 턴은 뺀다. 클라이언트가 보낸 값이므로 길이를 믿지 않는다.
 */
export function trimHistory(history: readonly HistoryTurn[]): HistoryTurn[] {
  return history
    .filter((t) => t.question.trim() !== "")
    .slice(-MAX_HISTORY_TURNS)
    .map((t) => ({
      question: [...t.question.trim()].slice(0, MAX_QUESTION_CHARS).join(""),
      answer: [...t.answer.trim()].slice(0, MAX_HISTORY_ANSWER_CHARS).join(""),
    }));
}

/**
 * 직전 질문에서 MIN_INTERVAL_MS 가 지나지 않았는가. 직전 기록이 없거나 읽을 수 없으면 막지 않는다.
 * 시계가 거꾸로 간 경우(last 가 미래)도 막지 않는다. 막는 쪽으로 넘어지면 회복할 길이 없다.
 */
export function isTooSoon(lastAskedAt: string | null, now: Date): boolean {
  if (!lastAskedAt) return false;
  const last = Date.parse(lastAskedAt);
  if (!Number.isFinite(last)) return false;
  const elapsed = now.getTime() - last;
  return elapsed >= 0 && elapsed < MIN_INTERVAL_MS;
}
