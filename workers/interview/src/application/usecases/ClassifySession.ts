import { isOwner } from "../../domain/access/KeyRecord";
import { CLASSIFY_COST_TURNS, isBudgetExhausted } from "../../domain/budget/BudgetPolicy";
import {
  answerTurnsOf,
  buildClassifierInput,
  candidateSetOf,
  CLASSIFIER_MAX_TOKENS,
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
  /** 형식이 틀렸거나 근거가 답에 없어 버린 항목의 수. 후보가 0개일 때 화면이 이유로 보여 주고 로그에도 남긴다 */
  dropped: number;
  /** 모델을 불렀는가. 답이 하나도 없는 세션은 부르지 않는다 */
  calledModel: boolean;
  /** 분류기에 넣은 답의 수. truncated 이면 원문의 답보다 적다 */
  consideredTurns: number;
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
 * 결정을 덮어쓰게 된다.
 *
 * 연달아 누른 요청: 모델을 부르기 전에 짧은 "분류 중" 표시(CandidateStore.claim)를 쓰고, 표시가 이미
 * 있으면 409 다. 끝나면(성공이든 실패든) 표시를 지운다. 화면도 요청 중에는 단추를 막는다.
 * NOTE 표시를 읽고 쓰는 사이에도 틈이 남는다(KV 에 조건부 쓰기가 없다). 두 요청이 같은 순간에 들어오면
 * 둘 다 모델을 부르고 예산을 두 번 쓰며 나중 저장이 남는다. 표시를 쓴 워커가 죽으면 만료(120초)까지
 * 다시 누를 수 없다.
 *
 * 실패와 예산:
 * - 모델 호출이 스트림 전에 실패: 누적하지 않고 저장하지 않는다. 다시 누를 수 있다
 * - 모델이 답했는데 JSON 배열을 읽지 못함(잘림, 거절, 형식 실패): 누적하고 저장하지 않는다. 502
 *   CLASSIFIER_UNREADABLE 이고 다시 누를 수 있다. 다시 누르면 또 쓴다
 * - 모델이 배열을 냈는데 후보가 0개(빈 배열이거나 항목이 모두 근거 대조에서 떨어졌다): 누적하고 빈 문서를
 *   버린 수와 함께 저장한다. "분류했다"는 사실이 남아야 같은 세션에 돈을 반복해 쓰지 않는다. 다시 돌릴
 *   길은 없다
 * - 모델을 기다리는 사이에 면접이 지워짐: 누적은 됐고 저장하지 않는다(409 TRANSCRIPT_GONE). 저장 직전의
 *   확인을 지난 뒤에 지워졌으면 저장한 뒤의 확인이 방금 쓴 문서를 치우고 같은 409 를 내거나, 지우기가
 *   기록을 고친 뒤의 두 번째 후보 지우기로 치운다(C9K-438)
 * - 모델이 답했는데 결과 저장이 실패: 누적은 이미 됐고 아무것도 저장되지 않는다. 다시 누를 수 있고,
 *   다시 누르면 모델을 또 부르고 예산을 또 쓴다. 저장소가 실패한 드문 경우라 받아들인다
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

  if (!(await deps.candidates.claim(of))) {
    throw new AppError("CLASSIFY_IN_PROGRESS", 409, "이 면접의 후보를 뽑는 중입니다");
  }
  try {
    return await classify(deps, of, input.now);
  } finally {
    // 표시를 지우다 실패해도 처음의 결과(또는 실패)를 바꾸지 않는다. 표시는 만료로 사라진다
    await deps.candidates.release(of).catch(() => undefined);
  }
}

async function classify(
  deps: ClassifySessionDeps,
  of: { keyId: string; sessionId: string },
  now: Date,
): Promise<ClassifySessionResult> {
  const stored = await deps.records.readTranscript(of);
  if (stored.kind !== "value" || !isKnownTranscript(stored.value)) {
    throw new AppError("TRANSCRIPT_GONE", 409, "대화 원문을 읽지 못해 후보를 뽑을 수 없습니다");
  }

  const classifierInput = buildClassifierInput(answerTurnsOf(stored.value.messages));
  const consideredTurns = classifierInput.answers.length;
  let set: CandidateSet;
  let dropped = 0;
  let calledModel = false;

  if (consideredTurns === 0) {
    set = candidateSetOf({
      ...of,
      classifiedAt: now.toISOString(),
      truncated: false,
      candidates: [],
      dropped: 0,
      consideredTurns,
    });
  } else {
    if (isBudgetExhausted(await deps.budget.spent(now))) {
      throw new AppError("BUDGET_EXCEEDED", 503, "월 전역 예산 상한에 도달했습니다");
    }
    // 여기서 던지면(상류 거부 등) 아무것도 누적하지 않고 저장하지 않는다
    const stream = await deps.model.stream({
      system: CLASSIFIER_SYSTEM,
      messages: [{ role: "user", content: classifierInput.text }],
      maxTokens: CLASSIFIER_MAX_TOKENS,
    });
    calledModel = true;
    let raw = "";
    try {
      for await (const chunk of stream) raw += chunk;
    } finally {
      for (let i = 0; i < CLASSIFY_COST_TURNS; i++) await deps.budget.accrue(now);
    }
    const parsed = parseClassifierOutput(raw, classifierInput.answers);
    // 잘렸거나 거절했거나 형식이 틀린 출력은 "고를 것이 없다"와 다르다. 저장하지 않아 다시 누를 수 있다.
    // 모델은 이미 불렀으므로 예산은 위에서 누적했다
    if (parsed.kind === "unreadable") {
      throw new AppError("CLASSIFIER_UNREADABLE", 502, "모델의 답을 읽지 못했습니다. 다시 시도할 수 있습니다");
    }
    dropped = parsed.dropped;
    set = candidateSetOf({
      ...of,
      classifiedAt: now.toISOString(),
      truncated: classifierInput.truncated,
      candidates: parsed.candidates,
      dropped,
      consideredTurns,
    });
  }

  // 모델을 기다리는 사이에 소유자가 이 면접을 지웠을 수 있다. 지운 세션에 후보(답변 조각을 담는다)를
  // 남기지 않도록 저장 직전에 기록을 다시 읽는다
  if (!(await stillLive(deps, of))) {
    throw new AppError("TRANSCRIPT_GONE", 409, "후보를 뽑는 사이에 면접이 지워져 저장하지 않았습니다");
  }

  await deps.candidates.save(set);

  // 위의 확인과 저장 사이에도 지우기가 끼어들 수 있다(KV 에 조건부 쓰기가 없다, C9K-438). 지우기는
  // 원문, 리포트, 후보를 지우고 마지막에 기록을 고친 뒤 후보를 한 번 더 지운다. 저장한 뒤에 다시 읽은
  // 기록이 지워져 있으면 방금 쓴 문서는 지우기가 지나간 자리에 남은 것이라 여기서 치우고 409 를 낸다.
  // 기록이 아직 살아 있으면 지우기가 오지 않았거나 기록을 고치기 전이다. 뒤의 경우는 지우기의 두 번째
  // 후보 지우기가 치운다. 둘이 맞물려 강한 일관성 아래에서는 문서가 남지 않는다.
  // 치우는 것은 지워진 것이 확인됐을 때뿐이다. 지운 시각이 적힌 기록이거나, 처음에 있던 기록이 사라졌을
  // 때(손상 기록 치우기가 기록 키를 지운다. 기록이 없으면 이 문서를 치울 화면도 없다). 손상됐거나
  // 모르는 판이거나 저장소가 실패해 확인하지 못했으면 아무것도 지우지 않고 결과를 돌려준다. 예산을 써서
  // 받은 결과를 잘못된 읽기 한 번으로 잃지 않게 하려는 것이다(지우기와 같은 계약).
  // NOTE KV 는 최종 일관성이라 이 읽기도, 지우기의 두 번째 지우기도 옛 값을 볼 수 있어 문서가 남을 수
  // 있다. 그때는 다시 보기가 알리고(leftoverCandidates) 지우기를 다시 누르면 치워진다. 통계도 지운
  // 세션의 후보를 세지 않는다
  const after = await deps.records.findRecord(of.keyId, of.sessionId).catch(() => null);
  const gone =
    after !== null &&
    (after.kind === "missing" ||
      (after.kind === "value" && isKnownRecord(after.value) && belongsTo(after.value, of) && isDeleted(after.value)));
  if (gone) {
    // 치우다 실패해도 응답은 같다. 남은 문서는 위의 화면 경로로 치운다
    await deps.candidates.remove(of).catch(() => undefined);
    throw new AppError("TRANSCRIPT_GONE", 409, "후보를 뽑는 사이에 면접이 지워져 저장하지 않았습니다");
  }

  return { candidates: set.candidates.map(viewOf), truncated: set.truncated, dropped, calledModel, consideredTurns };
}

/** 이 세션의 기록이 있고 지워지지 않았는가. 저장소가 실패하면 던진다 */
async function stillLive(
  deps: ClassifySessionDeps,
  of: { keyId: string; sessionId: string },
): Promise<boolean> {
  const found = await deps.records.findRecord(of.keyId, of.sessionId);
  return found.kind === "value" && isKnownRecord(found.value) && belongsTo(found.value, of) && !isDeleted(found.value);
}
