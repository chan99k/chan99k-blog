import {
  candidateSetBelongsTo,
  isKnownCandidateSet,
  viewOf,
  type CandidateView,
} from "../../domain/interview/Candidate";
import type { Message } from "../../domain/interview/Session";
import {
  belongsTo,
  isKnownRecord,
  isKnownReport,
  isKnownTranscript,
  recordDamage,
  summarize,
  type SessionSummary,
  type StoredReport,
} from "../../domain/interview/SessionRecord";
import { AppError, CorruptRecordError } from "../../errors";
import type { CandidateStore, SessionRecordStore } from "../ports";

/** 상세의 구획 가운데 기록은 있다고 하는데 내주지 못한 것 */
export type HistorySection = "transcript" | "report" | "candidates";

export interface ReadSessionHistoryResult {
  session: SessionSummary;
  /** 대화 원문. 지웠거나 내주지 못했으면 null */
  messages: Message[] | null;
  /** 종료 리포트. 만들지 못했거나 지웠거나 내주지 못했으면 null */
  report: StoredReport | null;
  /**
   * 이 세션에서 나온 표현 후보와 처리 결과(대기, 승인, 버림). 아직 뽑지 않았으면 null 이다.
   * 뽑았는데 고를 것이 없었으면 빈 배열이다. 둘을 가르는 이유: 화면이 "뽑기"를 권할지 정한다
   */
  candidates: CandidateView[] | null;
  /** 후보를 뽑을 때 형식이 틀렸거나 근거가 답에 없어 버린 항목의 수. 뽑지 않았으면 0 이다 */
  droppedCandidates: number;
  /** 답변이 길어 뒤의 턴을 빼고 뽑았는가 */
  candidatesTruncated: boolean;
  /** 뽑을 때 분류기에 넣은 답의 수. 뽑지 않았거나 예전 문서라 모르면 null 이다 */
  consideredTurns: number | null;
  /**
   * 지운 세션에 후보 문서가 남아 있는가(C9K-438). 분류가 지우기와 겹치면 지운 뒤에 저장된 문서가
   * 남을 수 있다. 화면이 이것을 보고 "남은 후보 치우기"(지우기를 다시 부른다)를 보여 준다.
   * 내용은 내주지 않는다. 지운 면접의 답변 조각이 들어 있다. 손상된 문서도 남은 것으로 본다(지우기가
   * 치운다). 저장소가 실패해 확인하지 못했으면 false 이고 unavailable 에 candidates 를 싣는다.
   * 지우지 않은 세션은 늘 false 다
   */
  leftoverCandidates: boolean;
  /**
   * 저장된 값이 손상된 구획. 값이 없거나, JSON 이 아니거나, 읽을 줄 모르는 판이거나, 모양이
   * 틀리다. 다시 읽어도 같다. 화면은 "읽지 못했습니다"와 함께 지우기를 권한다.
   * 구획 하나 때문에 상세 전체를 실패시키지 않는 이유: 상세가 열려야 지우기 단추가 보인다
   */
  unreadable: HistorySection[];
  /**
   * 저장소가 실패해 지금 내주지 못한 구획. 값은 멀쩡할 수 있다. 화면은 "잠시 뒤 다시
   * 시도"를 안내하고 지우기를 권하지 않는다
   */
  unavailable: HistorySection[];
}

/**
 * 지난 면접 하나를 다시 읽는다. 읽기 전용이다.
 * 기록은 (주체, 세션 id)로 찾는다. 남의 세션 id 를 알아도 자기 기록이 아니면 없는 것이다.
 */
export async function readSessionHistory(
  deps: { records: SessionRecordStore; candidates: CandidateStore },
  input: { keyId: string; sessionId: string },
): Promise<ReadSessionHistoryResult> {
  const found = await deps.records.findRecord(input.keyId, input.sessionId);
  // 손상된 기록(JSON 이 아니거나, 객체가 아니거나, 아는 판인데 모양이 틀리다)은 없는 것으로
  // 숨기지 않는다. 지우기가 같은 기준(recordDamage)으로 치운다
  if (found.kind === "corrupt" || (found.kind === "value" && recordDamage(found.value) === "damaged")) {
    throw new CorruptRecordError("record");
  }
  const record = found.kind === "value" ? found.value : null;
  // 읽을 줄 모르는 판의 기록, 그리고 본문이 요청과 다른 주체나 세션의 것인 기록은 없는
  // 것으로 본다. 기준은 저장소가 돌려준 본문이 아니라 요청(인증된 주체)이다
  if (!isKnownRecord(record) || !belongsTo(record, input)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }

  const of = { keyId: input.keyId, sessionId: input.sessionId };
  const unreadable: HistorySection[] = [];
  const unavailable: HistorySection[] = [];

  let messages: Message[] | null = null;
  if (record.hasTranscript) {
    const stored = await deps.records.readTranscript(of).catch(() => null);
    if (stored === null) unavailable.push("transcript");
    // 기록은 있다고 하는데 값이 없는 경우(missing)도 손상이다
    else if (stored.kind === "value" && isKnownTranscript(stored.value)) messages = messagesOf(stored.value.messages);
    else unreadable.push("transcript");
  }

  let report: StoredReport | null = null;
  if (record.hasReport) {
    const stored = await deps.records.readReport(of).catch(() => null);
    if (stored === null) unavailable.push("report");
    else if (stored.kind === "value" && isKnownReport(stored.value)) report = reportOf(stored.value);
    else unreadable.push("report");
  }

  // 후보 문서는 기록의 필드가 아니라 자리로 찾는다. 지운 세션은 내용을 읽지 않고 남았는지만 본다
  let leftoverCandidates = false;
  let candidates: CandidateView[] | null = null;
  let droppedCandidates = 0;
  let candidatesTruncated = false;
  let consideredTurns: number | null = null;
  if (record.deletedAt === null) {
    const stored = await deps.candidates.find(of).catch(() => null);
    if (stored === null) unavailable.push("candidates");
    else if (stored.kind === "value" && isKnownCandidateSet(stored.value) && candidateSetBelongsTo(stored.value, of)) {
      candidates = stored.value.candidates.map(viewOf);
      droppedCandidates = stored.value.dropped ?? 0;
      candidatesTruncated = stored.value.truncated;
      consideredTurns = stored.value.consideredTurns ?? null;
    } else if (stored.kind !== "missing") unreadable.push("candidates");
  } else {
    const stored = await deps.candidates.find(of).catch(() => null);
    // 확인하지 못했으면 남았다고 하지 않는다(치우기 단추를 내지 않는다). 대신 내주지 못한 구획으로
    // 싣는다. 싣지 않으면 화면이 "후보도 함께 지웠습니다"라고 단정한다(C9K-441)
    if (stored === null) unavailable.push("candidates");
    leftoverCandidates = stored !== null && stored.kind !== "missing";
  }

  return {
    session: summarize(record),
    messages,
    report,
    candidates,
    droppedCandidates,
    candidatesTruncated,
    consideredTurns,
    leftoverCandidates,
    unreadable,
    unavailable,
  };
}

/** 아는 필드(role, content)만 골라 내보낸다. 리포트와 같은 이유다 */
function messagesOf(stored: readonly Message[]): Message[] {
  return stored.map((message) => ({ role: message.role, content: message.content }));
}

/** 아는 필드만 골라 내보낸다. 저장된 값에 더 있는 필드를 화면으로 흘리지 않는다 */
function reportOf(stored: StoredReport): StoredReport {
  return {
    schemaVersion: stored.schemaVersion,
    sessionId: stored.sessionId,
    date: stored.date,
    question: stored.question,
    summary: stored.summary,
    strengths: stored.strengths,
    weaknesses: stored.weaknesses,
    next: stored.next,
  };
}
