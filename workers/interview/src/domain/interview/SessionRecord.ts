import { drillDate } from "../drill/Drill";
import type { ClosingReport } from "./ClosingReport";
import { findQuestion, type QuestionCategory } from "./Question";
import type { Message, Session } from "./Session";

/** 면접의 주제. 질문의 분류이고, 질문 없이 시작했거나 목록에 없는 질문이면 unknown 이다 */
export type Topic = QuestionCategory | "unknown";

const TOPICS: readonly Topic[] = ["spring", "kotlin", "java", "infra", "design", "unknown"];

export function isTopic(value: unknown): value is Topic {
  return typeof value === "string" && (TOPICS as readonly string[]).includes(value);
}

/**
 * 이 코드가 읽을 줄 아는 세션 기록의 판.
 *
 * 판을 올리는 규칙 (배포 뒤에는 KV 에 옛 기록이 남으므로 이 규칙이 옛 기록의 운명을 정한다):
 * - 선택 필드를 더하는 것은 판을 올리지 않는다. 읽는 쪽이 없는 필드에 기본값을 준다.
 *   지금 판의 기록에 모르는 필드가 더 있어도 그대로 읽는다.
 * - 필드의 뜻을 바꾸거나 필드를 뺄 때만 판을 올린다. 그때 읽는 쪽은 옛 판도 계속 받아서
 *   (이 집합에 새 판을 더하고 옛 판을 지우지 않는다) 옛 기록이 목록과 상세에서 사라지지
 *   않게 한다. 옛 판을 새 모양으로 읽는 변환도 그때 함께 넣는다.
 * - 이 집합에 없는 판은 이 코드보다 새 코드가 쓴 기록이다. 모양을 짐작해 읽지 않는다.
 */
export const SESSION_RECORD_VERSION = 1;
const READABLE_RECORD_VERSIONS: ReadonlySet<unknown> = new Set([SESSION_RECORD_VERSION]);

export function isReadableRecordVersion(version: unknown): boolean {
  return READABLE_RECORD_VERSIONS.has(version);
}

/** 파싱되는 ISO 시각인가. 기록의 시각은 통계와 정렬이 그대로 쓴다 */
export function isIsoTime(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/** 0 이상의 유한한 정수인가. NaN 과 Infinity 는 JSON 을 거치면 null 이 되지만 여기서도 거른다 */
export function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * 세션 기록 = 끝난 면접 한 번을 묶는 기록 (ADR-045 결정 10, C9K-418 결정 3).
 *
 * 면접이 끝나면 대화 원문과 종료 리포트가 각각 저장되고, 이 기록이 그 둘이 있는지를 든다.
 * 원문과 리포트의 자리(키)는 기록에 적지 않는다. 자리는 언제나 주체와 세션 id 로 정해지고
 * 저장소가 계산한다. 사본을 적어 두면 사본이 틀렸을 때 남의 것을 가리키게 된다.
 *
 * 질문의 문장과 주제는 기록할 때의 값을 그대로 담는다(스냅샷). 나중에 질문 목록이 바뀌어도
 * 옛 기록이 무엇을 물었는지 읽을 수 있어야 한다.
 *
 * KV 에 기간 제한 없이 남는 기록이다. 모양을 바꿀 때는 SESSION_RECORD_VERSION 의 규칙을 따른다.
 *
 * 표현 후보(조각 7b)의 자리는 여기 두지 않았다. 원문과 리포트의 키를 적지 않는 것과 같은
 * 이유다. 조각 7b 가 필요한 모양을 선택 필드로 더한다(판을 올리지 않는다).
 */
export interface SessionRecord {
  schemaVersion: 1;
  sessionId: string;
  /** "owner:{email}". 기록의 주인 */
  keyId: string;
  /** 시작할 때 서버가 확정한 질문의 id. 질문 없이 시작한 세션은 null */
  questionId: string | null;
  /** 첫 질문의 문장(스냅샷). 질문 없이 시작했으면 빈 문자열 */
  question: string;
  /** 기록할 때의 주제(스냅샷) */
  topic: Topic;
  /** ISO 8601 */
  startedAt: string;
  endedAt: string;
  turnCount: number;
  /** 대화 원문이 저장돼 있는가. 지웠으면 false */
  hasTranscript: boolean;
  /** 종료 리포트가 저장돼 있는가. 만들지 못했거나 지웠으면 false */
  hasReport: boolean;
  /** 지우기를 누른 시각. 지우지 않았으면 null */
  deletedAt: string | null;
}

/**
 * 저장소에서 꺼낸 값이 이 코드가 읽을 줄 아는 세션 기록인가.
 * 모르는 판의 기록은 목록에서 거르고 상세에서는 없는 것으로 본다. 모양을 짐작해 읽지 않는다.
 * 아는 필드만 확인한다. 더 있는 필드는 막지 않는다(선택 필드를 더하는 길).
 */
export function isKnownRecord(value: unknown): value is SessionRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isReadableRecordVersion(v.schemaVersion) &&
    typeof v.sessionId === "string" &&
    typeof v.keyId === "string" &&
    (v.questionId === null || typeof v.questionId === "string") &&
    typeof v.question === "string" &&
    isTopic(v.topic) &&
    isIsoTime(v.startedAt) &&
    isIsoTime(v.endedAt) &&
    isCount(v.turnCount) &&
    typeof v.hasTranscript === "boolean" &&
    typeof v.hasReport === "boolean" &&
    (v.deletedAt === null || isIsoTime(v.deletedAt))
  );
}

/** 대화 원문. 화면에 보였던 글자 그대로다(종료 리포트 꼬리는 이미 떼어져 있다) */
export interface SessionTranscript {
  schemaVersion: 1;
  sessionId: string;
  messages: Message[];
}

/**
 * 저장하는 종료 리포트 (C9K-412 결정 7 의 필드 가운데 날짜, 질문, 총평, 강점, 약점,
 * 다음 연습). "연결된 후보"는 조각 7b 가 선택 필드로 더한다. 내려받기 형식(yml)은 이 타입을
 * 옮겨 적는 쪽의 일이다.
 */
export interface StoredReport extends ClosingReport {
  schemaVersion: 1;
  sessionId: string;
  /** YYYY-MM-DD, Asia/Seoul. 면접을 시작한 날 */
  date: string;
  /** 첫 질문의 문장. 질문 없이 시작했으면 빈 문자열 */
  question: string;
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
  };
}

/**
 * 닫힌 세션에서 기록을 만든다. 원문은 항상 함께 저장하므로 hasTranscript 는 true 다.
 * 주제는 지금의 질문 목록에서 찾아 적는다. 이 시점이 주제를 정하는 유일한 때다.
 */
export function sessionRecordOf(
  session: Session,
  at: { endedAt: string; hasReport: boolean },
): SessionRecord {
  return {
    schemaVersion: 1,
    sessionId: session.sessionId,
    keyId: session.key,
    questionId: session.questionId ?? null,
    question: seedQuestionOf(session),
    topic: findQuestion(session.questionId)?.category ?? "unknown",
    startedAt: session.startedAt,
    endedAt: at.endedAt,
    turnCount: session.turnCount,
    hasTranscript: true,
    hasReport: at.hasReport,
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

export function isDeleted(record: Pick<SessionRecord, "deletedAt">): boolean {
  return record.deletedAt !== null;
}

/**
 * 지운 뒤의 기록. 원문과 리포트가 없다고 적고 지운 시각을 남긴다. 기록 자체는 남긴다.
 * 통계가 세션 수를 이 기록으로 세고, 조각 7b 의 후보가 이 세션에 매달리기 때문이다.
 */
export function markDeleted(record: SessionRecord, at: string): SessionRecord {
  return { ...record, hasTranscript: false, hasReport: false, deletedAt: at };
}

/**
 * 화면에 보내는 세션 기록이자 목록 한 줄. 주체의 주소는 싣지 않는다.
 * 목록에서는 question 이 잘려 있을 수 있다(저장소가 목록용 요약을 따로 들 때의 한도).
 */
export interface SessionSummary {
  sessionId: string;
  questionId: string | null;
  /** 기록할 때의 질문 문장. 질문 없이 시작했으면 null */
  question: string | null;
  topic: Topic;
  startedAt: string;
  endedAt: string;
  turnCount: number;
  hasTranscript: boolean;
  hasReport: boolean;
  deletedAt: string | null;
}

export function summarize(record: SessionRecord): SessionSummary {
  return {
    sessionId: record.sessionId,
    questionId: record.questionId,
    question: record.question === "" ? null : record.question,
    topic: record.topic,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    turnCount: record.turnCount,
    hasTranscript: record.hasTranscript,
    hasReport: record.hasReport,
    deletedAt: record.deletedAt,
  };
}

/** 최근에 시작한 것이 앞에 온다 */
export function newestFirst<T extends { startedAt: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}
