import type { Drill } from "../../domain/drill/Drill";
import { uuidv7 } from "../../domain/drill/Id";
import type { ModelVerdict, SelfReport } from "../../domain/drill/StuckRecord";
import { parseVerdictTail } from "../../domain/drill/VerdictTail";
import type { DrillStore } from "../ports";

/** 이 턴 수에 닿으면 <done/>이 없어도 닫는다 (E7) */
const MAX_TURN = 5;

export interface RecordStuckInput {
  drill: Drill;
  turn: number;
  /** 직전 면접관 메시지. 세션에 꼬리째 저장돼 있어 여기서 벗긴다 */
  question: string | null;
  answer: string;
  /** 이번 모델 답 원문(꼬리 포함) */
  reply: string;
  now: Date;
}

export interface RecordStuckResult {
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  done: boolean;
}

/**
 * 답 한 턴의 막힘 기록을 남긴다. 턴 1은 화면이 자동으로 보낸 "시작"이라 답이 아니다.
 * 꼬리가 없거나 깨져도 기록은 남긴다(E6). 판정이 빈 기록도 "그날 답했다"는 사실이다.
 */
export async function recordStuck(
  deps: { drills: DrillStore },
  input: RecordStuckInput,
): Promise<RecordStuckResult> {
  if (input.turn < 2) return { selfReport: null, modelVerdict: null, done: false };

  const parsed = parseVerdictTail(input.reply);
  await deps.drills.saveStuck({
    schemaVersion: 1,
    id: uuidv7(input.now.getTime(), crypto.getRandomValues(new Uint8Array(10))),
    keyId: input.drill.keyId,
    date: input.drill.date,
    postSlug: input.drill.postSlug,
    turn: input.turn,
    question: input.question === null ? "" : parseVerdictTail(input.question).visible,
    answer: input.answer,
    selfReport: parsed.selfReport,
    modelVerdict: parsed.modelVerdict,
    modelReason: parsed.modelReason,
    createdAt: input.now.toISOString(),
  });

  const done = parsed.done || input.turn >= MAX_TURN;
  if (done) {
    await deps.drills.saveDrill({ ...input.drill, status: "closed", closedAt: input.now.toISOString() });
  }
  return { selfReport: parsed.selfReport, modelVerdict: parsed.modelVerdict, done };
}
