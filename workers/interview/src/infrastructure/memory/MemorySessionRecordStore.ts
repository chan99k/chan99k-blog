import type { SessionRecordStore } from "../../application/ports";
import type {
  SessionRecord,
  SessionSummary,
  SessionTranscript,
  StoredReport,
} from "../../domain/interview/SessionRecord";
import {
  listMetaOf,
  recordKey,
  recordPrefix,
  reportKey,
  summaryFromMeta,
  summaryFromRecord,
  transcriptKey,
} from "../kv/KvSessionRecordStore";

interface Entry {
  value: string;
  metadata?: unknown;
}

/**
 * 세션 기록의 in-memory 어댑터. 유스케이스 테스트와 로컬 연습 런타임이 쓴다.
 * KV 어댑터와 같은 계약을 지킨다. 키 모양이 같고, 값을 JSON 문자열로 넣었다 빼며,
 * 기록을 쓸 때 목록용 요약(metadata)을 함께 쓰고, 목록은 그 요약으로 만들되 요약을 쓸 수
 * 없는 키만 기록을 읽는다.
 *
 * keys() 와 putRaw() 는 테스트가 저장소 안을 직접 보고 건드리려고 둔 창이다. 포트에는 없다.
 */
export function memorySessionRecordStore(): SessionRecordStore & {
  keys(): string[];
  putRaw(key: string, value: string, metadata?: unknown): void;
} {
  const entries = new Map<string, Entry>();
  const read = <T>(key: string): T | null => {
    const entry = entries.get(key);
    if (entry === undefined) return null;
    try {
      return JSON.parse(entry.value) as T;
    } catch {
      return null;
    }
  };

  return {
    keys: () => [...entries.keys()].sort(),
    putRaw: (key, value, metadata) => void entries.set(key, { value, metadata }),
    findRecord: async (keyId, sessionId) => read<SessionRecord>(recordKey(keyId, sessionId)),
    saveRecord: async (record) => {
      entries.set(recordKey(record.keyId, record.sessionId), {
        value: JSON.stringify(record),
        // KV 는 metadata 를 JSON 으로 직렬화해 둔다. 같은 왕복을 거친다
        metadata: JSON.parse(JSON.stringify(listMetaOf(record))),
      });
    },
    listSummaries: async (keyId) => {
      const prefix = recordPrefix(keyId);
      const summaries: SessionSummary[] = [];
      for (const [name, entry] of entries) {
        if (!name.startsWith(prefix)) continue;
        const sessionId = name.slice(prefix.length);
        const summary =
          summaryFromMeta(entry.metadata, sessionId) ??
          summaryFromRecord(read<unknown>(name), { keyId, sessionId });
        if (summary) summaries.push(summary);
      }
      return summaries;
    },
    saveTranscript: async (keyId, transcript) => {
      entries.set(transcriptKey({ keyId, sessionId: transcript.sessionId }), {
        value: JSON.stringify(transcript),
      });
    },
    saveReport: async (keyId, report) => {
      entries.set(reportKey({ keyId, sessionId: report.sessionId }), { value: JSON.stringify(report) });
    },
    readTranscript: async (of) => read<SessionTranscript>(transcriptKey(of)),
    readReport: async (of) => read<StoredReport>(reportKey(of)),
    removeTranscript: async (of) => void entries.delete(transcriptKey(of)),
    removeReport: async (of) => void entries.delete(reportKey(of)),
  };
}
