import {
  candidateSetBelongsTo,
  decide,
  isKnownCandidateSet,
  viewOf,
  type CandidateView,
  type Decision,
} from "../../domain/interview/Candidate";
import { AppError, CorruptRecordError } from "../../errors";
import type { CandidateStore } from "../ports";

const REJECTION = {
  "not-found": () => new AppError("CANDIDATE_NOT_FOUND", 404, "표현 후보를 찾을 수 없습니다"),
  "already-decided": () => new AppError("CANDIDATE_DECIDED", 409, "이미 승인했거나 버린 후보입니다"),
  "invalid-text": () => new AppError("VALIDATION_ERROR", 400, "승인할 문단은 비어 있지 않고 600자 이하여야 합니다"),
} as const;

/**
 * 표현 후보 하나를 승인하거나(고쳐서 승인 포함) 버린다 (C9K-400 결정 4).
 *
 * 문서는 요청의 주체와 세션 id 로 찾는다. 남의 세션 id 를 알아도 자기 주체의 자리 밖은 읽지 못하고,
 * 본문의 주인이 요청과 다르면 없는 것으로 본다(ReadSessionHistory 와 같은 기준).
 *
 * 승인은 KV 의 문서만 바꾼다. 파일로 옮기는 일은 맥의 스크립트가 하고(scripts/export-expressions.mjs)
 * 그 파일도 draft 로 시작한다. 이 승인만으로 공개되는 길은 없다.
 * NOTE 읽고 고쳐 쓰는 사이에 잠금이 없다. 같은 세션의 후보 둘을 동시에 정하면 한쪽 결정이 사라질
 * 수 있다. 소유자 한 사람이 쓰는 화면이고, 화면은 한 번에 하나씩 보낸다.
 */
export async function decideCandidate(
  deps: { candidates: CandidateStore },
  input: { keyId: string; sessionId: string; candidateId: string; decision: Decision; now: Date },
): Promise<CandidateView> {
  const of = { keyId: input.keyId, sessionId: input.sessionId };
  const found = await deps.candidates.find(of);
  if (found.kind === "corrupt") throw new CorruptRecordError("record");
  const set = found.kind === "value" ? found.value : null;
  if (!isKnownCandidateSet(set) || !candidateSetBelongsTo(set, of)) throw REJECTION["not-found"]();

  const result = decide(set, input.candidateId, input.decision, input.now.toISOString());
  if (!result.ok) throw REJECTION[result.reason]();
  await deps.candidates.save(result.set);
  return viewOf(result.candidate);
}
