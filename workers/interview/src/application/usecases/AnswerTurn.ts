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

export interface AnswerTurnDeps {
  sessions: SessionStore;
  budget: BudgetLedger;
  corpus: CorpusReader;
  model: InterviewerModel;
}

export interface AnswerTurnInput {
  key: string;
  sessionId: string;
  content: string | undefined;
  now: Date;
}

export interface AnswerTurnResult {
  /** 면접관 응답 토큰 스트림 */
  stream: AsyncIterable<string>;
  /** 스트림이 끝난 뒤 호출 — 세션 저장과 비용 누적 */
  onComplete(full: string): Promise<void>;
}

/**
 * 답변 한 턴. 게이트를 통과한 뒤에야 모델을 부른다 —
 * 순서가 곧 비용 방어선이므로 검사 순서를 바꾸지 않는다.
 */
export async function answerTurn(
  deps: AnswerTurnDeps,
  input: AnswerTurnInput,
): Promise<AnswerTurnResult> {
  if (!input.content) throw new AppError("VALIDATION_ERROR", 400, "content가 필요합니다");

  // 계층1: 사용자 입력 토큰 폭탄 방지
  if (exceedsInputLimit(input.content)) {
    throw new AppError("TOKEN_LIMIT", 400, "입력이 턴당 토큰 상한을 초과했습니다");
  }

  // 계층4: 전역 월 예산 — 호출 전 차단
  if (isBudgetExhausted(await deps.budget.spent(input.now))) {
    throw new AppError("BUDGET_EXCEEDED", 503, "월 전역 예산 상한에 도달했습니다");
  }

  const loaded = await deps.sessions.find(input.sessionId);
  if (!loaded) throw new AppError("SESSION_NOT_FOUND", 404, "세션을 찾을 수 없습니다");
  if (!isOwnedBy(loaded, input.key)) {
    throw new AppError("SESSION_FORBIDDEN", 403, "다른 키로 생성한 세션에 접근할 수 없습니다");
  }

  const [persona, posts] = [await deps.corpus.persona(), await deps.corpus.publishedPosts()];
  const system = buildSystemPrompt(persona, posts);

  const asked = withUserMessage(loaded, input.content);
  const stream = await deps.model.stream({
    system,
    messages: toModelMessages(asked.messages),
  });

  return {
    stream,
    onComplete: async (full) => {
      await deps.sessions.save(withAssistantMessage(asked, full));
      await deps.budget.accrue(input.now); // 계층4 사후 누적
    },
  };
}
