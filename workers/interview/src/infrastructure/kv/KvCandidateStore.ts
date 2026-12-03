import type {
  ArchiveRef,
  CandidateListing,
  CandidateStore,
  CandidateSummary,
  SkippedRecord,
} from "../../application/ports";
import {
  candidateSetBelongsTo,
  countCandidates,
  isKnownCandidateSet,
  isReadableCandidateVersion,
  type CandidateCounts,
  type CandidateSet,
} from "../../domain/interview/Candidate";
import { isCount, isIsoTime } from "../../domain/interview/SessionRecord";
import { FALLBACK_BATCH, sessionIdFromKey, storedFromText } from "./KvSessionRecordStore";

/**
 * 후보 문서의 키 모양. KV 어댑터와 in-memory 어댑터가 같은 모양을 쓴다.
 *
 *   candidate:{keyId}:{sessionId}   한 세션의 표현 후보 문서
 *
 * 세션 기록(session:, transcript:, report:)과 같은 규칙이다. 주체가 키에 들어가고, 자리는
 * 주체와 세션 id 로 계산하며, 어떤 기록에도 이 키의 사본을 적지 않는다.
 */
export const candidatePrefix = (keyId: string) => `candidate:${keyId}:`;
export const candidateKey = (of: ArchiveRef) => `${candidatePrefix(of.keyId)}${of.sessionId}`;
/**
 * "분류 중" 표시. 접두사가 candidate: 가 아니라서 후보 목록(list)에 섞이지 않는다.
 * 만료는 KV 의 최소값(60초)보다 넉넉하고, 분류 한 번(모델 호출 30초 안팎)보다 길게 잡는다
 */
export const classifyingKey = (of: ArchiveRef) => `classifying:${of.keyId}:${of.sessionId}`;
export const CLASSIFYING_TTL_SEC = 120;

/**
 * 목록용 요약. 문서를 put 할 때 KV metadata 로 함께 쓴다. 승인 화면의 목록과 통계의 승인 비율은
 * 이 요약만으로 만들고 문서를 하나씩 읽지 않는다. 문단과 근거 조각은 싣지 않는다(길이가 정해지지
 * 않았고, metadata 는 list 결과에 그대로 실려 나간다).
 *
 * v 는 요약의 판, rv 는 함께 쓴 문서의 판이다. 규칙은 세션 기록의 목록용 요약(ListMeta)과 같다.
 */
export const CANDIDATE_META_VERSION = 1;
const READABLE_META_VERSIONS: ReadonlySet<unknown> = new Set([CANDIDATE_META_VERSION]);

export interface CandidateMeta {
  v: 1;
  rv: number;
  classifiedAt: string;
  counts: CandidateCounts;
}

export function candidateMetaOf(set: CandidateSet): CandidateMeta {
  return {
    v: CANDIDATE_META_VERSION,
    rv: set.schemaVersion,
    classifiedAt: set.classifiedAt,
    counts: countCandidates(set.candidates),
  };
}

function isCounts(value: unknown): value is CandidateCounts {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    isCount(c.total) &&
    isCount(c.pending) &&
    isCount(c.approved) &&
    isCount(c.discarded) &&
    c.pending + c.approved + c.discarded === c.total
  );
}

export type CandidateMetaReading =
  | { kind: "summary"; summary: CandidateSummary }
  | { kind: "skip" }
  | { kind: "unusable" };

/** metadata 를 목록 한 줄로 읽는다. 모양이 조금이라도 다르면 unusable 이고 호출부가 문서를 읽는다 */
export function readCandidateMeta(meta: unknown, sessionId: string): CandidateMetaReading {
  if (typeof meta !== "object" || meta === null) return { kind: "unusable" };
  const m = meta as Record<string, unknown>;
  if (!READABLE_META_VERSIONS.has(m.v) || typeof m.rv !== "number") return { kind: "unusable" };
  if (!isReadableCandidateVersion(m.rv)) return { kind: "skip" };
  if (!isIsoTime(m.classifiedAt) || !isCounts(m.counts)) return { kind: "unusable" };
  return { kind: "summary", summary: { sessionId, classifiedAt: m.classifiedAt, counts: m.counts } };
}

export type CandidateReading =
  | { kind: "summary"; summary: CandidateSummary }
  | { kind: "skipped"; reason: SkippedRecord["reason"] };

/** metadata 를 쓸 수 없는 키의 목록 한 줄을 문서 본문(글자)에서 만든다 */
export function readCandidateTextForList(
  text: string,
  who: { keyId: string; sessionId: string },
): CandidateReading {
  const stored = storedFromText(text);
  if (stored.kind !== "value") return { kind: "skipped", reason: "unreadable" };
  const value = stored.value;
  if (!isKnownCandidateSet(value)) {
    const version =
      typeof value === "object" && value !== null ? (value as Record<string, unknown>).schemaVersion : undefined;
    const future = version !== undefined && !isReadableCandidateVersion(version);
    return { kind: "skipped", reason: future ? "version" : "unreadable" };
  }
  if (!candidateSetBelongsTo(value, who)) return { kind: "skipped", reason: "unreadable" };
  return {
    kind: "summary",
    summary: { sessionId: who.sessionId, classifiedAt: value.classifiedAt, counts: countCandidates(value.candidates) },
  };
}

/**
 * 후보 문서 어댑터. 세션 기록과 같은 네임스페이스(DRILLS)를 쓴다. 어떤 put 에도 expirationTtl 을
 * 주지 않는다. 지우는 것은 세션의 "지우기"뿐이고, 그때 계산한 키 하나를 지운다(list 를 쓰지 않는다).
 * NOTE KV list 는 최종 일관성이라 방금 뽑은 후보가 승인 목록에 바로 안 보일 수 있다. 받아들인다.
 */
export function kvCandidateStore(kv: KVNamespace): CandidateStore {
  return {
    find: async (of) => storedFromText(await kv.get(candidateKey(of), "text")),
    save: async (set) => {
      await kv.put(candidateKey(set), JSON.stringify(set), { metadata: candidateMetaOf(set) });
    },
    list: async (keyId) => {
      const prefix = candidatePrefix(keyId);
      const entries: { name: string; metadata?: unknown }[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await kv.list({ prefix, cursor });
        entries.push(...page.keys);
        if (page.list_complete) break;
        cursor = page.cursor;
      }

      const listing: CandidateListing = { summaries: [], skipped: [] };
      const unread: string[] = [];
      for (const entry of entries) {
        const sessionId = sessionIdFromKey(entry.name, prefix);
        if (sessionId === null) continue;
        const reading = readCandidateMeta(entry.metadata, sessionId);
        if (reading.kind === "summary") listing.summaries.push(reading.summary);
        else if (reading.kind === "skip") listing.skipped.push({ sessionId, reason: "version" });
        else unread.push(sessionId);
      }
      const readOne = async (sessionId: string): Promise<CandidateReading | null> => {
        let text: string | null;
        try {
          text = await kv.get(candidateKey({ keyId, sessionId }), "text");
        } catch {
          return { kind: "skipped", reason: "error" };
        }
        if (text === null) return null;
        return readCandidateTextForList(text, { keyId, sessionId });
      };
      for (let i = 0; i < unread.length; i += FALLBACK_BATCH) {
        const ids = unread.slice(i, i + FALLBACK_BATCH);
        const readings = await Promise.all(ids.map(readOne));
        readings.forEach((reading, index) => {
          if (reading === null) return;
          if (reading.kind === "summary") listing.summaries.push(reading.summary);
          else listing.skipped.push({ sessionId: ids[index], reason: reading.reason });
        });
      }
      return listing;
    },
    remove: (of) => kv.delete(candidateKey(of)),
    claim: async (of) => {
      if ((await kv.get(classifyingKey(of))) !== null) return false;
      await kv.put(classifyingKey(of), "1", { expirationTtl: CLASSIFYING_TTL_SEC });
      return true;
    },
    release: (of) => kv.delete(classifyingKey(of)),
  };
}
