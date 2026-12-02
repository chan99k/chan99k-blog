import type { ArchiveRef, SessionRecordStore } from "../../application/ports";
import {
  isKnownRecord,
  isTopic,
  summarize,
  type SessionRecord,
  type SessionSummary,
  type SessionTranscript,
  type StoredReport,
} from "../../domain/interview/SessionRecord";

/**
 * 세션 기록의 키 모양. KV 어댑터와 in-memory 어댑터가 같은 모양을 쓴다.
 *
 *   session:{keyId}:{sessionId}      세션 기록
 *   transcript:{keyId}:{sessionId}   대화 원문
 *   report:{keyId}:{sessionId}       종료 리포트
 *
 * 주체(keyId)가 키에 들어가는 이유는 DRILLS 의 다른 키와 같다(D3). 소유자가 여럿이 되어도
 * 다시 쓰지 않고, 남의 세션 id 를 알아도 자기 주체의 접두사 밖은 읽지 못한다.
 * 원문과 리포트의 키는 기록에 적지 않고 여기서 계산한다.
 */
export const recordPrefix = (keyId: string) => `session:${keyId}:`;
export const recordKey = (keyId: string, sessionId: string) => `${recordPrefix(keyId)}${sessionId}`;
export const transcriptKey = (of: ArchiveRef) => `transcript:${of.keyId}:${of.sessionId}`;
export const reportKey = (of: ArchiveRef) => `report:${of.keyId}:${of.sessionId}`;

/**
 * 목록용 요약. 기록을 put 할 때 KV metadata 로 함께 쓴다. 목록은 list 결과의 metadata 만으로
 * 만들어서 기록마다 get 하지 않는다.
 *
 * metadata 는 1024바이트까지다. 길이가 정해지지 않은 값은 질문 문장 하나라서 그것만 자른다.
 * 한글은 UTF-8 로 글자당 3바이트이고 JSON 에서 이스케이프되는 글자는 6바이트까지 간다.
 * 80글자면 넉넉히 480바이트 안쪽이고 나머지 필드는 300바이트를 넘지 않는다.
 * 모양을 바꾸면 v 를 올린다. v 가 다르거나 모양이 틀린 metadata 는 버리고 기록을 읽는다.
 */
export const LIST_META_VERSION = 1;
export const LIST_QUESTION_CHARS = 80;
export const KV_METADATA_LIMIT_BYTES = 1024;

export interface ListMeta extends Omit<SessionSummary, "sessionId"> {
  v: 1;
}

/** 글자(코드 포인트) 단위로 자른다. 잘렸으면 끝에 말줄임표를 붙인다 */
export function truncateQuestion(text: string): string {
  const chars = [...text];
  if (chars.length <= LIST_QUESTION_CHARS) return text;
  return `${chars.slice(0, LIST_QUESTION_CHARS - 1).join("")}…`;
}

export function listMetaOf(record: SessionRecord): ListMeta {
  const { sessionId: _sessionId, ...summary } = summarize(record);
  void _sessionId;
  return {
    v: LIST_META_VERSION,
    ...summary,
    question: summary.question === null ? null : truncateQuestion(summary.question),
  };
}

/**
 * metadata 를 목록 한 줄로 읽는다. 모양이 조금이라도 다르면 null 이다.
 * 세션 id 는 metadata 가 아니라 키에서 온다. 키가 진짜 자리이기 때문이다.
 */
export function summaryFromMeta(meta: unknown, sessionId: string): SessionSummary | null {
  if (typeof meta !== "object" || meta === null) return null;
  const m = meta as Record<string, unknown>;
  const ok =
    m.v === LIST_META_VERSION &&
    (m.questionId === null || typeof m.questionId === "string") &&
    (m.question === null || typeof m.question === "string") &&
    isTopic(m.topic) &&
    typeof m.startedAt === "string" &&
    typeof m.endedAt === "string" &&
    typeof m.turnCount === "number" &&
    typeof m.hasTranscript === "boolean" &&
    typeof m.hasReport === "boolean" &&
    typeof m.candidateCount === "number" &&
    (m.deletedAt === null || typeof m.deletedAt === "string");
  if (!ok) return null;
  return {
    sessionId,
    questionId: m.questionId as string | null,
    question: m.question as string | null,
    topic: m.topic as SessionSummary["topic"],
    startedAt: m.startedAt as string,
    endedAt: m.endedAt as string,
    turnCount: m.turnCount as number,
    hasTranscript: m.hasTranscript as boolean,
    hasReport: m.hasReport as boolean,
    candidateCount: m.candidateCount as number,
    deletedAt: m.deletedAt as string | null,
  };
}

/**
 * metadata 를 쓸 수 없는 키의 목록 한 줄을 기록 본문에서 만든다. 읽을 줄 모르는 판이거나
 * 키와 본문의 주인이 다르면 null 이다(목록에서 뺀다). 질문은 metadata 와 같은 길이로 자른다.
 */
export function summaryFromRecord(
  value: unknown,
  who: { keyId: string; sessionId: string },
): SessionSummary | null {
  if (!isKnownRecord(value)) return null;
  if (value.keyId !== who.keyId || value.sessionId !== who.sessionId) return null;
  return { sessionId: who.sessionId, ...listMetaOfSummary(value) };
}

function listMetaOfSummary(record: SessionRecord): Omit<SessionSummary, "sessionId"> {
  const { v: _v, ...rest } = listMetaOf(record);
  void _v;
  return rest;
}

/**
 * 세션 기록 어댑터. 오늘의 질문과 같은 네임스페이스(DRILLS)를 쓴다. 둘 다 소유자만 읽는
 * 만료 없는 기록이다. 어떤 put 에도 expirationTtl 을 주지 않는다(C9K-418 결정 4).
 *
 * 목록은 접두사 list 로 만든다. 인덱스 키를 두면 동시 쓰기에서 갱신이 유실된다(D5).
 * NOTE KV list 는 최종 일관성이라 방금 끝낸 면접이 목록에 바로 안 보일 수 있다. 받아들인다.
 * 지우기는 list 를 쓰지 않는다. 주체와 세션 id 로 계산한 키를 그대로 지운다.
 */
export function kvSessionRecordStore(kv: KVNamespace): SessionRecordStore {
  return {
    findRecord: (keyId, sessionId) => kv.get<SessionRecord>(recordKey(keyId, sessionId), "json"),
    saveRecord: async (record) => {
      await kv.put(recordKey(record.keyId, record.sessionId), JSON.stringify(record), {
        metadata: listMetaOf(record),
      });
    },
    listSummaries: async (keyId) => {
      const prefix = recordPrefix(keyId);
      const entries: { name: string; metadata?: unknown }[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await kv.list({ prefix, cursor });
        entries.push(...page.keys);
        if (page.list_complete) break;
        cursor = page.cursor;
      }
      const summaries = await Promise.all(
        entries.map(async (entry) => {
          const sessionId = entry.name.slice(prefix.length);
          const fromMeta = summaryFromMeta(entry.metadata, sessionId);
          if (fromMeta) return fromMeta;
          // metadata 가 없거나 모양이 틀린 키만 기록을 읽는다. 읽을 수 없는 기록은 뺀다
          const value = await kv.get<unknown>(entry.name, "json").catch(() => null);
          return summaryFromRecord(value, { keyId, sessionId });
        }),
      );
      return summaries.filter((s): s is SessionSummary => s !== null);
    },
    saveTranscript: async (keyId, transcript) => {
      await kv.put(transcriptKey({ keyId, sessionId: transcript.sessionId }), JSON.stringify(transcript));
    },
    saveReport: async (keyId, report) => {
      await kv.put(reportKey({ keyId, sessionId: report.sessionId }), JSON.stringify(report));
    },
    readTranscript: (of) => kv.get<SessionTranscript>(transcriptKey(of), "json"),
    readReport: (of) => kv.get<StoredReport>(reportKey(of), "json"),
    removeTranscript: (of) => kv.delete(transcriptKey(of)),
    removeReport: (of) => kv.delete(reportKey(of)),
  };
}
