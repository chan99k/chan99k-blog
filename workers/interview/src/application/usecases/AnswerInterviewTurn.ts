import type { ClosingReport } from "../../domain/interview/ClosingReport";
import type { SessionRecordStore } from "../ports";
import { answerTurn, type AnswerTurnDeps } from "./AnswerTurn";
import { recordSession } from "./RecordSession";

export interface AnswerInterviewTurnInput {
  key: string;
  sessionId: string;
  content: string;
  now: Date;
  /** AnswerTurnInput.turnsRemaining 과 같다. owner 는 null */
  turnsRemaining?: number | null;
}

export interface InterviewTurnFinish {
  ended: boolean;
  report: ClosingReport | null;
  /**
   * 이번 턴으로 면접이 끝났을 때만 뜻이 있다. 세션 기록을 남겼으면 true.
   * 끝나지 않은 턴은 기록할 것이 없어 false 다.
   */
  recorded: boolean;
}

export interface AnswerInterviewTurnResult {
  stream: AsyncIterable<string>;
  /** 세션 저장과 예산 누적을 먼저 하고, 면접이 끝났으면 세션 기록을 남긴다 */
  onComplete(full: string): Promise<InterviewTurnFinish>;
}

/**
 * 면접 한 턴. 턴 자체는 AnswerTurn 그대로이고, 이번 턴으로 면접이 끝나면 세션 기록을 남긴다.
 * 오늘의 질문이 AnswerDrillTurn 으로 막힘 기록을 얹는 것과 같은 모양이다.
 * 비용 게이트는 AnswerTurn 안에 있다. 이 함수는 모델 호출 앞에 아무것도 더하지 않는다.
 */
export async function answerInterviewTurn(
  deps: AnswerTurnDeps & { records: SessionRecordStore },
  input: AnswerInterviewTurnInput,
): Promise<AnswerInterviewTurnResult> {
  const turn = await answerTurn(deps, input);

  return {
    stream: turn.stream,
    onComplete: async (full) => {
      const { ended, report, session } = await turn.onComplete(full);
      if (!ended) return { ended, report, recorded: false };

      // 기록에 실패해도 면접은 이미 끝났고 리포트도 만들어졌다. 여기서 던지면 화면이
      // 리포트 대신 "스트림 처리 실패"를 본다. 실패를 finish 프레임으로 알려 화면이
      // "기록되지 않았다"고 말하게 한다. 원문은 이 턴의 세션에 한 시간 동안 남아 있다
      try {
        await recordSession(deps, { session, report, now: input.now });
        return { ended, report, recorded: true };
      } catch {
        return { ended, report, recorded: false };
      }
    },
  };
}
