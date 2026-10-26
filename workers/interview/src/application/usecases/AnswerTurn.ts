import { isBudgetExhausted } from "../../domain/budget/BudgetPolicy";
import {
  buildSystemPrompt,
  exceedsInputLimit,
  toModelMessages,
} from "../../domain/interview/Prompt";
import {
  isOwnedBy,
  withAssistantMessage,
  withUserMessage,
} from "../../domain/interview/Session";
import { AppError } from "../../errors";
import type {
  BudgetLedger,
  CorpusReader,
  InterviewerModel,
  SessionStore,
} from "../ports";

// 답변 문자수 상한. MAX_INPUT_TOKENS 는 토큰 단위라 다른 값이다
const MAX_ANSWER_CHARS = 4000;

export interface AnswerTurnDeps {
  sessions: SessionStore;
  budget: BudgetLedger;
  corpus: CorpusReader;
  model: InterviewerModel;
}

export interface AnswerTurnInput {
  key: string;
  sessionId: string;
  content: string;
  now: Date;
  /**
   * 시스템 프롬프트를 바꿔 끼운다. 오늘의 질문이 글 한 편만 넣을 때 쓴다.
   * 함수인 이유: 기본 프롬프트와 같은 자리(게이트 통과 뒤)에서 불려야 게이트 순서가 안 바뀐다.
   */
  promptFor?: () => Promise<string>;
}

export interface AnswerTurnResult {
  /** 면접관 응답 토큰 스트림 */
  stream: AsyncIterable<string>;
  /** 이번 턴 번호. 1부터, session.turnCount + 1 */
  turn: number;
  /** 이번 답 직전의 면접관 메시지. 없으면 null. 저장된 원문 그대로다 */
  question: string | null;
  /** 스트림이 끝난 뒤 호출 - 세션 저장과 비용 누적 */
  onComplete(full: string): Promise<void>;
}

/**
 * 답변 한 턴. 게이트를 통과한 뒤에야 모델을 부른다 -
 * 순서가 곧 비용 방어선이므로 검사 순서를 바꾸지 않는다.
 */
export async function answerTurn(
  deps: AnswerTurnDeps,
  input: AnswerTurnInput,
): Promise<AnswerTurnResult> {
  if (input.content.trim() === "")
    throw new AppError("VALIDATION_ERROR", 400, "content가 필요합니다");

  // 계층1: 사용자 입력 토큰 폭탄 방지
  if (exceedsInputLimit(input.content)) {
    throw new AppError("TOKEN_LIMIT", 400, "입력이 턴당 토큰 상한을 초과했습니다");
  }

  if (input.content.trim().length > MAX_ANSWER_CHARS) {
    throw new AppError("VALIDATION_ERROR", 400, "content는 4000자 이하여야 합니다");
  }

  // 계층4: 전역 월 예산 - 호출 전 차단
  if (isBudgetExhausted(await deps.budget.spent(input.now))) {
    throw new AppError("BUDGET_EXCEEDED", 503, "월 전역 예산 상한에 도달했습니다");
  }

  const loaded = await deps.sessions.find(input.sessionId);
  if (!loaded) throw new AppError("SESSION_NOT_FOUND", 404, "세션을 찾을 수 없습니다");
  if (!isOwnedBy(loaded, input.key)) {
    throw new AppError("SESSION_FORBIDDEN", 403, "다른 키로 생성한 세션에 접근할 수 없습니다");
  }

  const system = input.promptFor
    ? await input.promptFor()
    : buildSystemPrompt(await deps.corpus.persona(), await deps.corpus.publishedPosts());
  const previous = loaded.messages.at(-1);

  const asked = withUserMessage(loaded, input.content, input.now.toISOString());
  const stream = await deps.model.stream({
    system,
    messages: toModelMessages(asked.messages),
  });

  return {
    stream,
    turn: loaded.turnCount + 1,
    question: previous?.role === "assistant" ? previous.content : null,
    onComplete: async (full) => {
      await deps.sessions.save(withAssistantMessage(asked, full, input.now.toISOString()));
      await deps.budget.accrue(input.now); // 계층4 사후 누적
    },
  };
}
