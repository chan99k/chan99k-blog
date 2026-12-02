import type { ArchiveRef, SessionRecordStore } from "../../application/ports";
import {
  isCount,
  isIsoTime,
  isKnownRecord,
  isReadableRecordVersion,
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
 * 100글자면 최악에도 600바이트이고 나머지 필드는 300바이트를 넘지 않는다. 지금 질문 목록에서
 * 가장 긴 문장이 86글자라 평소에는 잘리지 않는다.
 *
 * 판이 둘이다.
 * - v: 이 요약의 모양. 규칙은 세션 기록의 판과 같다(선택 필드 추가는 올리지 않고, 뜻이
 *   바뀌거나 필드를 뺄 때만 올리며 읽는 쪽은 옛 판도 받는다). 읽을 줄 모르는 v 의 요약은
 *   버리고 기록을 읽는다.
 *   NOTE v 를 올려 옛 판을 받지 않게 되면 목록이 기록을 전부 다시 읽는다. 그렇게 바꿀 때는
 *   기록을 새 요약으로 다시 쓰는 스크립트를 먼저 돌린다. 그 사이의 get 은 아래에서
 *   한 번에 FALLBACK_BATCH 개까지만 낸다.
 * - rv: 함께 쓴 기록 본문의 판(schemaVersion). 목록이 본문을 읽지 않고도 읽을 줄 모르는
 *   판의 기록을 거를 수 있게 한다.
 *
 * 요약이 멀쩡하면 본문은 보지 않는다. 요약과 본문은 put 한 번으로 함께 쓰이므로 어긋나려면
 * 누군가 이 어댑터를 거치지 않고 값을 고쳐야 한다. 그런 기록은 목록에는 나오고 상세에서 걸린다.
 */
export const LIST_META_VERSION = 1;
const READABLE_META_VERSIONS: ReadonlySet<unknown> = new Set([LIST_META_VERSION]);
export const LIST_QUESTION_CHARS = 100;
export const KV_METADATA_LIMIT_BYTES = 1024;
/** 요약을 쓸 수 없어 기록을 읽어야 할 때 한 번에 내는 get 의 수 */
export const FALLBACK_BATCH = 20;

export interface ListMeta extends Omit<SessionSummary, "sessionId"> {
  v: 1;
  rv: number;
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
    rv: record.schemaVersion,
    ...summary,
    question: summary.question === null ? null : truncateQuestion(summary.question),
  };
}

/** metadata 를 읽은 결과. skip 은 "읽을 줄 모르는 판의 기록이니 본문을 읽지 말고 빼라"다 */
export type MetaReading =
  | { kind: "summary"; summary: SessionSummary }
  | { kind: "skip" }
  | { kind: "unusable" };

/**
 * metadata 를 목록 한 줄로 읽는다. 모양이 조금이라도 다르면 unusable 이고 호출부가 기록을 읽는다.
 * 세션 id 는 metadata 가 아니라 키에서 온다. 키가 진짜 자리이기 때문이다.
 */
export function readMeta(meta: unknown, sessionId: string): MetaReading {
  if (typeof meta !== "object" || meta === null) return { kind: "unusable" };
  const m = meta as Record<string, unknown>;
  if (!READABLE_META_VERSIONS.has(m.v)) return { kind: "unusable" };
  const ok =
    typeof m.rv === "number" &&
    (m.questionId === null || typeof m.questionId === "string") &&
    (m.question === null || typeof m.question === "string") &&
    isTopic(m.topic) &&
    isIsoTime(m.startedAt) &&
    isIsoTime(m.endedAt) &&
    isCount(m.turnCount) &&
    typeof m.hasTranscript === "boolean" &&
    typeof m.hasReport === "boolean" &&
    (m.deletedAt === null || isIsoTime(m.deletedAt));
  if (!ok) return { kind: "unusable" };
  if (!isReadableRecordVersion(m.rv)) return { kind: "skip" };
  return {
    kind: "summary",
    summary: {
      sessionId,
      questionId: m.questionId as string | null,
      question: m.question as string | null,
      topic: m.topic as SessionSummary["topic"],
      startedAt: m.startedAt as string,
      endedAt: m.endedAt as string,
      turnCount: m.turnCount as number,
      hasTranscript: m.hasTranscript as boolean,
      hasReport: m.hasReport as boolean,
      deletedAt: m.deletedAt as string | null,
    },
  };
}

/**
 * 키에서 접두사를 뗀 나머지가 세션 id 인가. 주체 이름이 접두사로 겹치면("owner:a" 와
 * "owner:a:b") 남의 키가 같은 접두사에 걸리고, 그때 나머지에 ":" 가 들어 있다.
 * 세션 id 는 UUID 라 ":" 가 없다.
 */
export function sessionIdFromKey(name: string, prefix: string): string | null {
  if (!name.startsWith(prefix)) return null;
  const rest = name.slice(prefix.length);
  return rest === "" || rest.includes(":") ? null : rest;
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
  const { v: _v, rv: _rv, ...rest } = listMetaOf(record);
  void _v;
  void _rv;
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
    // 값이 JSON 이 아니면 던진다(KV 의 "json" 읽기가 그렇다). 깨진 기록을 "없음"으로
    // 돌려주면 recordSession 이 그 자리를 덮어쓴다. in-memory 어댑터도 같이 던진다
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

      const summaries: SessionSummary[] = [];
      const unread: string[] = [];
      for (const entry of entries) {
        const sessionId = sessionIdFromKey(entry.name, prefix);
        if (sessionId === null) continue;
        const reading = readMeta(entry.metadata, sessionId);
        if (reading.kind === "summary") summaries.push(reading.summary);
        else if (reading.kind === "unusable") unread.push(sessionId);
      }
      // 요약을 쓸 수 없는 키만 기록을 읽는다. 읽을 수 없는 기록(깨진 JSON 포함)은 뺀다
      for (let i = 0; i < unread.length; i += FALLBACK_BATCH) {
        const batch = await Promise.all(
          unread.slice(i, i + FALLBACK_BATCH).map(async (sessionId) => {
            const value = await kv.get<unknown>(recordKey(keyId, sessionId), "json").catch(() => null);
            return summaryFromRecord(value, { keyId, sessionId });
          }),
        );
        summaries.push(...batch.filter((s): s is SessionSummary => s !== null));
      }
      return summaries;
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
