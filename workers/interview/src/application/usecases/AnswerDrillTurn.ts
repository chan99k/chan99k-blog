import { buildDrillPrompt } from "../../domain/drill/DrillPrompt";
import { AppError } from "../../errors";
import type { DrillStore } from "../ports";
import { answerTurn, type AnswerTurnDeps } from "./AnswerTurn";
import { recordStuck, type RecordStuckResult } from "./RecordStuck";

export interface AnswerDrillTurnInput {
  keyId: string;
  /** YYYY-MM-DD. 드릴을 연 날짜다. 자정을 넘겨도 바뀌지 않는다(E13) */
  date: string;
  content: string | undefined;
  now: Date;
}

export interface DrillTurnFinish extends RecordStuckResult {
  turn: number;
}

export interface AnswerDrillTurnResult {
  /** 모델 답 원문 스트림. 꼬리는 라우트가 벗긴다 */
  stream: AsyncIterable<string>;
  /** 세션 저장과 예산 누적을 먼저 하고 기록을 남긴다. 결과는 finish 프레임에 실린다 */
  onComplete(full: string): Promise<DrillTurnFinish>;
}

/**
 * 오늘의 질문 한 턴. 면접 한 턴(AnswerTurn)을 그대로 쓰고 프롬프트만 글 한 편으로 바꾼다.
 * 비용 게이트는 AnswerTurn 안에 있다. 여기서 앞서 하는 일은 비용 없는 KV 읽기뿐이다.
 */
export async function answerDrillTurn(
  deps: AnswerTurnDeps & { drills: DrillStore },
  input: AnswerDrillTurnInput,
): Promise<AnswerDrillTurnResult> {
  const drill = await deps.drills.findDrill(input.keyId, input.date);
  if (!drill) throw new AppError("DRILL_NOT_FOUND", 404, "오늘의 질문을 찾을 수 없습니다");
  if (drill.status !== "open" || !drill.sessionId) {
    throw new AppError("DRILL_NOT_OPEN", 409, "열려 있지 않은 오늘의 질문입니다");
  }

  const turn = await answerTurn(deps, {
    key: input.keyId,
    sessionId: drill.sessionId,
    content: input.content,
    now: input.now,
    promptFor: async () => {
      const post = await deps.corpus.post(drill.postSlug);
      if (post === null) throw new AppError("CORPUS_READ_ERROR", 500, "오늘의 글을 읽지 못했습니다");
      return buildDrillPrompt(await deps.corpus.persona(), post);
    },
  });

  return {
    stream: turn.stream,
    onComplete: async (full) => {
      await turn.onComplete(full);
      const result = await recordStuck(deps, {
        drill,
        turn: turn.turn,
        question: turn.question,
        answer: input.content ?? "",
        reply: full,
        now: input.now,
      });
      return { turn: turn.turn, ...result };
    },
  };
}
