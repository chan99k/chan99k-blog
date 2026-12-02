import type { SessionRecordStore, SkippedRecord } from "../../application/ports";
import type {
  SessionRecord,
  SessionSummary,
} from "../../domain/interview/SessionRecord";
import {
  listMetaOf,
  recordKey,
  recordPrefix,
  readMeta,
  readRecordTextForList,
  reportKey,
  sessionIdFromKey,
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
  // 값이 JSON 이 아니면 던진다. KV 의 "json" 읽기와 같은 계약이다. null 로 돌려주면
  // 유스케이스 테스트(이 어댑터로 돈다)가 KV 에서의 동작과 다른 것을 보게 된다
  const read = <T>(key: string): T | null => {
    const entry = entries.get(key);
    return entry === undefined ? null : (JSON.parse(entry.value) as T);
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
      const skipped: SkippedRecord[] = [];
      for (const [name, entry] of entries) {
        const sessionId = sessionIdFromKey(name, prefix);
        if (sessionId === null) continue;
        const meta = readMeta(entry.metadata, sessionId);
        if (meta.kind === "summary") {
          summaries.push(meta.summary);
        } else if (meta.kind === "skip") {
          skipped.push({ sessionId, reason: "version" });
        } else {
          const reading = readRecordTextForList(entry.value, { keyId, sessionId });
          if (reading.kind === "summary") summaries.push(reading.summary);
          else skipped.push({ sessionId, reason: reading.reason });
        }
      }
      return { summaries, skipped };
    },
    saveTranscript: async (keyId, transcript) => {
      entries.set(transcriptKey({ keyId, sessionId: transcript.sessionId }), {
        value: JSON.stringify(transcript),
      });
    },
    saveReport: async (keyId, report) => {
      entries.set(reportKey({ keyId, sessionId: report.sessionId }), { value: JSON.stringify(report) });
    },
    readTranscript: async (of) => read<unknown>(transcriptKey(of)),
    readReport: async (of) => read<unknown>(reportKey(of)),
    removeTranscript: async (of) => void entries.delete(transcriptKey(of)),
    removeReport: async (of) => void entries.delete(reportKey(of)),
  };
}
