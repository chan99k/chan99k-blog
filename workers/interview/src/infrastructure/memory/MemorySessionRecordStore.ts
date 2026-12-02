import type { SessionRecordStore } from "../../application/ports";
import type {
  SessionRecord,
  SessionTranscript,
  StoredReport,
} from "../../domain/interview/SessionRecord";
import {
  assertRemovableKey,
  assertReportKey,
  assertTranscriptKey,
  recordKey,
  reportKey,
  transcriptKey,
} from "../kv/KvSessionRecordStore";

/**
 * 세션 기록의 in-memory 어댑터. 유스케이스 테스트와 로컬 연습 런타임이 쓴다.
 * KV 어댑터와 같은 키 모양을 쓰고, 값도 같은 방식(JSON 문자열)으로 넣었다 뺀다.
 * 저장한 객체를 호출부가 나중에 바꿔도 저장된 값이 따라 바뀌지 않는다.
 *
 * keys() 는 테스트가 "무엇이 남았는가"를 직접 보려고 둔 창이다. 포트에는 없다.
 */
export function memorySessionRecordStore(): SessionRecordStore & { keys(): string[] } {
  const values = new Map<string, string>();
  const read = <T>(key: string): T | null => {
    const raw = values.get(key);
    return raw === undefined ? null : (JSON.parse(raw) as T);
  };

  return {
    keys: () => [...values.keys()].sort(),
    findRecord: async (keyId, sessionId) => read<SessionRecord>(recordKey(keyId, sessionId)),
    saveRecord: async (record) => {
      values.set(recordKey(record.keyId, record.sessionId), JSON.stringify(record));
    },
    listRecords: async (keyId) => {
      const prefix = recordKey(keyId, "");
      return [...values.keys()]
        .filter((name) => name.startsWith(prefix))
        .map((name) => read<SessionRecord>(name))
        .filter((r): r is SessionRecord => r !== null);
    },
    saveTranscript: async (keyId, transcript) => {
      const key = transcriptKey(keyId, transcript.sessionId);
      values.set(key, JSON.stringify(transcript));
      return key;
    },
    saveReport: async (keyId, report) => {
      const key = reportKey(keyId, report.sessionId);
      values.set(key, JSON.stringify(report));
      return key;
    },
    readTranscript: async (of, key) => {
      assertTranscriptKey(of, key);
      return read<SessionTranscript>(key);
    },
    readReport: async (of, key) => {
      assertReportKey(of, key);
      return read<StoredReport>(key);
    },
    remove: async (of, key) => {
      assertRemovableKey(of, key);
      values.delete(key);
    },
  };
}
