import { isBudgetExhausted } from "../../domain/budget/BudgetPolicy";
import {
  buildSystemPrompt,
  exceedsInputLimit,
  toModelMessages,
} from "../../domain/interview/Prompt";
import {
  isEnded,
  isOwnedBy,
  withAssistantMessage,
  withConclusion,
  withUserMessage,
  type Session,
} from "../../domain/interview/Session";
import {
  parseClosingReport,
  withClosingDirective,
  withReportFormat,
  type ClosingReport,
} from "../../domain/interview/ClosingReport";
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
  /**
   * 이번 턴을 소비한 뒤 남은 reviewer 턴 수. owner 는 null.
   * 0 이면 이번 응답이 마지막이라 마무리 지시문을 붙이고, 리포트가 없어도 세션을 닫는다.
   * 없으면 null 과 같다(오늘의 질문은 넘기지 않는다).
   */
  turnsRemaining?: number | null;
}

export interface AnswerTurnResult {
  /** 면접관 응답 토큰 스트림 */
  stream: AsyncIterable<string>;
  /** 이번 턴 번호. 1부터, session.turnCount + 1 */
  turn: number;
  /** 이번 답 직전의 면접관 메시지. 없으면 null. 저장된 원문 그대로다 */
  question: string | null;
  /**
   * 스트림이 끝난 뒤 호출 - 세션 저장과 비용 누적.
   * ended: 이번 턴으로 세션을 닫았는지. report: 종료 리포트, 없거나 깨졌으면 null.
   * session: 방금 저장한 세션. 닫힌 세션을 기록으로 옮기는 쪽(AnswerInterviewTurn)이
   * 저장소를 다시 읽지 않게 하려고 돌려준다. 화면으로 보내는 값이 아니다
   */
  onComplete(
    full: string,
  ): Promise<{ ended: boolean; report: ClosingReport | null; session: Session }>;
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

  // 모델 호출 전에 던져야 rate-limit 이 c.error 로 보고 턴을 환불한다
  if (isEnded(loaded)) {
    throw new AppError("SESSION_ENDED", 409, "이미 끝난 면접입니다. 새 면접을 시작해 주세요");
  }

  // 기본 경로만 corpus를 읽는다 - promptFor가 있으면 그 경로는 건너뛴다
  async function defaultSystem(): Promise<string> {
    const base = withReportFormat(
      buildSystemPrompt(await deps.corpus.persona(), await deps.corpus.publishedPosts()),
    );
    return input.turnsRemaining === 0 ? withClosingDirective(base) : base;
  }
  const system = input.promptFor ? await input.promptFor() : await defaultSystem();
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
      const at = input.now.toISOString();
      if (input.promptFor) {
        const saved = withAssistantMessage(asked, full, at);
        await deps.sessions.save(saved);
        await deps.budget.accrue(input.now);
        return { ended: false, report: null, session: saved };
      }

      const { visible, report } = parseClosingReport(full);
      const replied = withAssistantMessage(asked, visible, at);
      // 리포트가 있으면 닫는다(owner 포함). 마지막 턴이면 리포트가 없어도 닫는다
      const ended = report !== null || input.turnsRemaining === 0;
      const saved = ended ? withConclusion(replied, at) : replied;
      await deps.sessions.save(saved);
      await deps.budget.accrue(input.now); // 계층4 사후 누적
      return { ended, report, session: saved };
    },
  };
}
