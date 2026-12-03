import { isOwner } from "../../domain/access/KeyRecord";
import { CLASSIFY_COST_TURNS, isBudgetExhausted } from "../../domain/budget/BudgetPolicy";
import {
  answerTurnsOf,
  buildClassifierInput,
  candidateSetOf,
  CLASSIFIER_SYSTEM,
  parseClassifierOutput,
  viewOf,
  type CandidateSet,
  type CandidateView,
} from "../../domain/interview/Candidate";
import {
  belongsTo,
  isDeleted,
  isKnownRecord,
  isKnownTranscript,
} from "../../domain/interview/SessionRecord";
import { AppError, CorruptRecordError } from "../../errors";
import type {
  BudgetLedger,
  CandidateStore,
  InterviewerModel,
  KeyStore,
  SessionRecordStore,
} from "../ports";

export interface ClassifySessionDeps {
  keys: KeyStore;
  records: SessionRecordStore;
  candidates: CandidateStore;
  budget: BudgetLedger;
  model: InterviewerModel;
}

export interface ClassifySessionResult {
  candidates: CandidateView[];
  truncated: boolean;
  /** 형식이 틀렸거나 근거가 답에 없어 버린 항목의 수. 화면에는 보내지 않고 라우트가 로그로 남긴다 */
  dropped: number;
  /** 모델을 불렀는가. 답이 하나도 없는 세션은 부르지 않는다 */
  calledModel: boolean;
}

/**
 * 끝난 면접 하나의 소유자 답변에서 표현 후보를 뽑는다 (조각 7b, C9K-400).
 *
 * **소유자가 승인 화면에서 눌러야 돈다.** 면접이 끝날 때 자동으로 돌리지 않는다. 면접마다 모델
 * 비용이 붙고, 분류의 실패가 면접 종료 응답에 끼어들 길을 아예 만들지 않으려는 것이다.
 *
 * owner 의 기록만 분류한다. 판정은 키 이름이 아니라 KEYS 의 레코드다(recordSession 과 같은 기준).
 * 라우트의 ownerOnly 가 먼저 막지만, 이 유스케이스를 다른 경로가 다시 써도 열리지 않게 한 번 더 본다.
 *
 * 비용: 턴은 소비하지 않는다. owner 는 계량하지 않는다(ADR-036, ConsumeTurnAllowance). 라우트가
 * rateLimitMiddleware 를 그대로 거쳐 모델 호출 앞의 한도 판정 구조는 면접 턴과 같다.
 * 예산은 쓴다. 호출 전에 월 예산을 보고, 모델이 응답을 시작한 뒤에만 CLASSIFY_COST_TURNS 만큼
 * 누적한다. 모델 호출 자체가 실패하면(스트림을 받기 전에 던지면) 누적하지 않는다. 면접 턴의
 * 누적(AnswerTurn 의 onComplete)과 같은 원칙이다. 스트림 도중에 실패하면 이미 토큰이 만들어졌으므로
 * 누적한다.
 *
 * 이미 후보 문서가 있는 세션은 다시 돌리지 않는다(409). 비용이 두 번 나가고, 소유자가 이미 내린
 * 결정을 덮어쓰게 된다. 실패하면 아무것도 저장하지 않으므로 다시 누를 수 있다.
 * NOTE 확인과 쓰기 사이에 잠금이 없다. 두 번 눌러 동시에 들어오면 둘 다 모델을 부르고 나중 것이
 * 남는다. 화면이 누른 동안 단추를 막는 것으로 줄인다. KV 에 조건부 쓰기가 없다.
 *
 * 후보가 하나도 나오지 않아도(모델이 고를 것이 없다고 했거나 형식이 틀렸다) 빈 문서를 저장한다.
 * "분류했다"는 사실이 남아야 같은 세션을 다시 돌려 비용을 또 쓰지 않는다.
 */
export async function classifySession(
  deps: ClassifySessionDeps,
  input: { keyId: string; sessionId: string; now: Date },
): Promise<ClassifySessionResult> {
  const of = { keyId: input.keyId, sessionId: input.sessionId };

  const owner = await deps.keys.find(input.keyId);
  if (!owner || !isOwner(owner)) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "소유자만 표현 후보를 뽑을 수 있습니다");
  }

  const found = await deps.records.findRecord(input.keyId, input.sessionId);
  if (found.kind === "corrupt") throw new CorruptRecordError("record");
  const record = found.kind === "value" ? found.value : null;
  if (!isKnownRecord(record) || !belongsTo(record, of)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }
  if (isDeleted(record) || !record.hasTranscript) {
    throw new AppError("TRANSCRIPT_GONE", 409, "대화 원문이 지워진 면접이라 후보를 뽑을 수 없습니다");
  }

  // 손상된 값이 있어도 덮어쓰지 않는다. 무엇이 있었는지 모른다
  const existing = await deps.candidates.find(of);
  if (existing.kind === "corrupt") throw new CorruptRecordError("record");
  if (existing.kind === "value") {
    throw new AppError("CANDIDATES_EXIST", 409, "이 면접은 이미 후보를 뽑았습니다");
  }

  const stored = await deps.records.readTranscript(of);
  if (stored.kind !== "value" || !isKnownTranscript(stored.value)) {
    throw new AppError("TRANSCRIPT_GONE", 409, "대화 원문을 읽지 못해 후보를 뽑을 수 없습니다");
  }

  const classifierInput = buildClassifierInput(answerTurnsOf(stored.value.messages));
  let set: CandidateSet;
  let dropped = 0;
  let calledModel = false;

  if (classifierInput.answers.length === 0) {
    set = candidateSetOf({ ...of, classifiedAt: input.now.toISOString(), truncated: false, candidates: [] });
  } else {
    if (isBudgetExhausted(await deps.budget.spent(input.now))) {
      throw new AppError("BUDGET_EXCEEDED", 503, "월 전역 예산 상한에 도달했습니다");
    }
    // 여기서 던지면(상류 거부 등) 아무것도 누적하지 않고 저장하지 않는다
    const stream = await deps.model.stream({
      system: CLASSIFIER_SYSTEM,
      messages: [{ role: "user", content: classifierInput.text }],
    });
    calledModel = true;
    let raw = "";
    try {
      for await (const chunk of stream) raw += chunk;
    } finally {
      for (let i = 0; i < CLASSIFY_COST_TURNS; i++) await deps.budget.accrue(input.now);
    }
    const parsed = parseClassifierOutput(raw, classifierInput.answers);
    dropped = parsed.dropped;
    set = candidateSetOf({
      ...of,
      classifiedAt: input.now.toISOString(),
      truncated: classifierInput.truncated,
      candidates: parsed.candidates,
    });
  }

  await deps.candidates.save(set);
  return { candidates: set.candidates.map(viewOf), truncated: set.truncated, dropped, calledModel };
}
