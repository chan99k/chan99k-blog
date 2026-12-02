import { drillDate } from "../drill/Drill";
import type { ClosingReport } from "./ClosingReport";
import { findQuestion, type QuestionCategory } from "./Question";
import type { Message, Session } from "./Session";

/**
 * 세션 기록 = 끝난 면접 한 번을 묶는 기록 (ADR-045 결정 10, C9K-418 결정 3).
 *
 * 면접이 끝나면 대화 원문과 종료 리포트가 각각 저장되고, 이 기록이 둘의 자리(키)를 든다.
 * 키는 저장소가 정해 돌려준 불투명한 문자열이다(TurnReceipt 와 같은 취지). 지울 때 "이
 * 세션의 것"을 접두사로 다시 찾지 않고 여기 적힌 키만 지목한다.
 *
 * 모양을 바꾸면 schemaVersion 을 올린다. KV 에 기간 제한 없이 남는 기록이다.
 */
export interface SessionRecord {
  schemaVersion: 1;
  sessionId: string;
  /** "owner:{email}". 기록의 주인 */
  keyId: string;
  /** 시작할 때 서버가 확정한 질문의 id. 질문 없이 시작한 세션은 null */
  questionId: string | null;
  /** ISO 8601 */
  startedAt: string;
  endedAt: string;
  turnCount: number;
  /** 대화 원문의 자리. 지웠으면 null */
  transcriptKey: string | null;
  /** 종료 리포트의 자리. 리포트를 만들지 못했거나 지웠으면 null */
  reportKey: string | null;
  /** 이 세션에서 나온 표현 후보들의 자리. 조각 7b 가 채운다 */
  candidateKeys: string[];
  /** 지우기를 누른 시각. 지우지 않았으면 null */
  deletedAt: string | null;
}

/** 대화 원문. 화면에 보였던 글자 그대로다(종료 리포트 꼬리는 이미 떼어져 있다) */
export interface SessionTranscript {
  schemaVersion: 1;
  sessionId: string;
  messages: Message[];
}

/**
 * 저장하는 종료 리포트 (C9K-412 결정 7 의 필드: 날짜, 질문, 총평, 강점, 약점, 다음 연습,
 * 연결된 후보). 내려받기 형식(yml)은 이 타입을 옮겨 적는 쪽의 일이다.
 */
export interface StoredReport extends ClosingReport {
  schemaVersion: 1;
  sessionId: string;
  /** YYYY-MM-DD, Asia/Seoul. 면접을 시작한 날 */
  date: string;
  /** 첫 질문의 문장. 질문 없이 시작했으면 빈 문자열 */
  question: string;
  /** 연결된 표현 후보의 자리. 조각 7b 가 채운다 */
  candidateKeys: string[];
}

/** 세션의 첫 질문 문장. 첫 메시지가 면접관의 것일 때만 질문이다 */
function seedQuestionOf(session: Session): string {
  const first = session.messages[0];
  return first?.role === "assistant" ? first.content : "";
}

export function transcriptOf(session: Session): SessionTranscript {
  return { schemaVersion: 1, sessionId: session.sessionId, messages: session.messages };
}

export function storedReportOf(session: Session, report: ClosingReport): StoredReport {
  return {
    schemaVersion: 1,
    sessionId: session.sessionId,
    date: drillDate(new Date(session.startedAt)),
    question: seedQuestionOf(session),
    summary: report.summary,
    strengths: report.strengths,
    weaknesses: report.weaknesses,
    next: report.next,
    candidateKeys: [],
  };
}

export function sessionRecordOf(
  session: Session,
  at: { endedAt: string; transcriptKey: string; reportKey: string | null },
): SessionRecord {
  return {
    schemaVersion: 1,
    sessionId: session.sessionId,
    keyId: session.key,
    questionId: session.questionId ?? null,
    startedAt: session.startedAt,
    endedAt: at.endedAt,
    turnCount: session.turnCount,
    transcriptKey: at.transcriptKey,
    reportKey: at.reportKey,
    candidateKeys: [],
    deletedAt: null,
  };
}

/** 이 기록이 그 주체의 그 세션의 것인가. 저장소가 돌려준 기록을 그대로 믿지 않으려고 쓴다 */
export function belongsTo(
  record: Pick<SessionRecord, "keyId" | "sessionId">,
  who: { keyId: string; sessionId: string },
): boolean {
  return record.keyId === who.keyId && record.sessionId === who.sessionId;
}

export function isDeleted(record: SessionRecord): boolean {
  return record.deletedAt !== null;
}

/**
 * 지운 뒤의 기록. 원문과 리포트의 자리를 비우고 지운 시각을 적는다. 기록 자체는 남긴다.
 * 후보의 자리(candidateKeys)가 여기 있고, 통계가 세션 수를 이 기록으로 세기 때문이다.
 */
export function markDeleted(record: SessionRecord, at: string): SessionRecord {
  return { ...record, transcriptKey: null, reportKey: null, deletedAt: at };
}

export type Topic = QuestionCategory | "unknown";

/** 질문 id 가 지금 목록에 없으면(질문이 빠졌거나 질문 없이 시작) unknown 이다 */
export function topicOf(record: Pick<SessionRecord, "questionId">): Topic {
  return findQuestion(record.questionId ?? undefined)?.category ?? "unknown";
}

/**
 * 화면에 보내는 세션 기록. 저장소의 키는 싣지 않는다. 키에는 소유자의 주소가 들어 있고,
 * 브라우저가 키를 되돌려 보내 무엇을 읽거나 지울지 정하게 두지 않으려는 뜻도 있다.
 */
export interface SessionSummary {
  sessionId: string;
  questionId: string | null;
  /** 지금 질문 목록에서 찾은 문장. 없으면 null */
  question: string | null;
  topic: Topic;
  startedAt: string;
  endedAt: string;
  turnCount: number;
  hasTranscript: boolean;
  hasReport: boolean;
  candidateCount: number;
  deletedAt: string | null;
}

export function summarize(record: SessionRecord): SessionSummary {
  return {
    sessionId: record.sessionId,
    questionId: record.questionId,
    question: findQuestion(record.questionId ?? undefined)?.text ?? null,
    topic: topicOf(record),
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    turnCount: record.turnCount,
    hasTranscript: record.transcriptKey !== null,
    hasReport: record.reportKey !== null,
    candidateCount: record.candidateKeys.length,
    deletedAt: record.deletedAt,
  };
}

/** 최근에 시작한 것이 앞에 온다 */
export function newestFirst(records: readonly SessionRecord[]): SessionRecord[] {
  return [...records].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}
