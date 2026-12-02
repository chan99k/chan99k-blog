import type { Message } from "../../domain/interview/Session";
import {
  belongsTo,
  isKnownRecord,
  isKnownReport,
  isKnownTranscript,
  summarize,
  type SessionSummary,
  type StoredReport,
} from "../../domain/interview/SessionRecord";
import { AppError } from "../../errors";
import type { SessionRecordStore } from "../ports";

/** 상세의 구획 가운데 저장된 값을 읽지 못한 것 */
export type UnreadableSection = "transcript" | "report";

export interface ReadSessionHistoryResult {
  session: SessionSummary;
  /** 대화 원문. 지웠거나 읽지 못했으면 null */
  messages: Message[] | null;
  /** 종료 리포트. 만들지 못했거나 지웠거나 읽지 못했으면 null */
  report: StoredReport | null;
  /**
   * 이 세션에서 나온 표현 후보와 처리 결과. 조각 7b 가 채운다. 지금은 항상 빈 배열이다.
   * 자리를 먼저 두는 이유는 화면이 세 구획(대화, 리포트, 후보)으로 고정돼 있어서다
   */
  candidates: never[];
  /**
   * 기록은 있다고 하는데 읽지 못한 구획. 값이 JSON 이 아니거나, 읽을 줄 모르는 판이거나,
   * 모양이 틀리거나, 저장소가 실패했다. 화면은 그 구획에 "읽지 못했습니다"를 보여 주고
   * 라우트는 로그를 남긴다. 구획 하나 때문에 상세 전체를 실패시키지 않는 이유: 상세가 열려야
   * 지우기 단추가 보이고, 읽지 못하는 원문도 지울 수는 있어야 한다
   */
  unreadable: UnreadableSection[];
}

/**
 * 지난 면접 하나를 다시 읽는다. 읽기 전용이다.
 * 기록은 (주체, 세션 id)로 찾는다. 남의 세션 id 를 알아도 자기 기록이 아니면 없는 것이다.
 */
export async function readSessionHistory(
  deps: { records: SessionRecordStore },
  input: { keyId: string; sessionId: string },
): Promise<ReadSessionHistoryResult> {
  const record: unknown = await deps.records.findRecord(input.keyId, input.sessionId);
  // 읽을 줄 모르는 판의 기록, 그리고 본문이 요청과 다른 주체나 세션의 것인 기록은 없는
  // 것으로 본다. 기준은 저장소가 돌려준 본문이 아니라 요청(인증된 주체)이다
  if (!isKnownRecord(record) || !belongsTo(record, input)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }

  const of = { keyId: input.keyId, sessionId: input.sessionId };
  const unreadable: UnreadableSection[] = [];

  let messages: Message[] | null = null;
  if (record.hasTranscript) {
    const value = await deps.records.readTranscript(of).catch(() => undefined);
    if (isKnownTranscript(value)) messages = value.messages;
    // 기록은 있다고 하는데 값이 없는 경우(null)도 읽지 못한 것이다
    else unreadable.push("transcript");
  }

  let report: StoredReport | null = null;
  if (record.hasReport) {
    const value = await deps.records.readReport(of).catch(() => undefined);
    if (isKnownReport(value)) report = reportOf(value);
    else unreadable.push("report");
  }

  return { session: summarize(record), messages, report, candidates: [], unreadable };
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
