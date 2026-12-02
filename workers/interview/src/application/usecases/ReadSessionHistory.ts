import type { Message } from "../../domain/interview/Session";
import {
  belongsTo,
  summarize,
  type SessionSummary,
  type StoredReport,
} from "../../domain/interview/SessionRecord";
import { AppError } from "../../errors";
import type { SessionRecordStore } from "../ports";

export interface ReadSessionHistoryResult {
  session: SessionSummary;
  /** 대화 원문. 지웠으면 null */
  messages: Message[] | null;
  /** 종료 리포트. 만들지 못했거나 지웠으면 null */
  report: Omit<StoredReport, "candidateKeys"> | null;
  /**
   * 이 세션에서 나온 표현 후보와 처리 결과. 조각 7b 가 채운다. 지금은 항상 빈 배열이다.
   * 자리를 먼저 두는 이유는 화면이 세 구획(대화, 리포트, 후보)으로 고정돼 있어서다
   */
  candidates: never[];
}

/**
 * 지난 면접 하나를 다시 읽는다. 읽기 전용이다.
 * 기록은 (주체, 세션 id)로 찾는다. 남의 세션 id 를 알아도 자기 기록이 아니면 없는 것이다.
 */
export async function readSessionHistory(
  deps: { records: SessionRecordStore },
  input: { keyId: string; sessionId: string },
): Promise<ReadSessionHistoryResult> {
  const record = await deps.records.findRecord(input.keyId, input.sessionId);
  // 기록 본문이 요청과 다른 주체나 세션의 것이면 없는 것으로 본다. 아래의 키 대조도
  // 기록이 아니라 요청(인증된 주체)을 기준으로 한다. 기록 본문을 기준으로 삼으면
  // 본문이 통째로 남의 것일 때 대조가 통과해 버린다
  if (!record || !belongsTo(record, input)) {
    throw new AppError("RECORD_NOT_FOUND", 404, "면접 기록을 찾을 수 없습니다");
  }

  const of = { keyId: input.keyId, sessionId: input.sessionId };
  const transcript = record.transcriptKey
    ? await deps.records.readTranscript(of, record.transcriptKey)
    : null;
  const stored = record.reportKey ? await deps.records.readReport(of, record.reportKey) : null;

  return {
    session: summarize(record),
    messages: transcript?.messages ?? null,
    report: stored ? withoutKeys(stored) : null,
    candidates: [],
  };
}

/** 저장소의 키는 화면으로 보내지 않는다(SessionSummary 와 같은 이유) */
function withoutKeys(report: StoredReport): Omit<StoredReport, "candidateKeys"> {
  return {
    schemaVersion: report.schemaVersion,
    sessionId: report.sessionId,
    date: report.date,
    question: report.question,
    summary: report.summary,
    strengths: report.strengths,
    weaknesses: report.weaknesses,
    next: report.next,
  };
}
