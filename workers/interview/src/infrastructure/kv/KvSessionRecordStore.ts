import type { ArchiveKey, SessionRecordStore } from "../../application/ports";
import type {
  SessionRecord,
  SessionTranscript,
  StoredReport,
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
 */
const recordPrefix = (keyId: string) => `session:${keyId}:`;
export const recordKey = (keyId: string, sessionId: string) => `${recordPrefix(keyId)}${sessionId}`;
export const transcriptKey = (keyId: string, sessionId: string): ArchiveKey =>
  `transcript:${keyId}:${sessionId}`;
export const reportKey = (keyId: string, sessionId: string): ArchiveKey =>
  `report:${keyId}:${sessionId}`;

/** remove 가 받는 키인가. 세션 기록이나 오늘의 질문 기록을 이 길로 지우지 못하게 한다 */
export function isRemovableKey(key: string): boolean {
  return key.startsWith("transcript:") || key.startsWith("report:");
}

/**
 * 세션 기록 어댑터. 오늘의 질문과 같은 네임스페이스(DRILLS)를 쓴다. 둘 다 소유자만 읽는
 * 만료 없는 기록이다. 어떤 put 에도 expirationTtl 을 주지 않는다(C9K-418 결정 4).
 *
 * 목록은 접두사 list 로 만든다. 인덱스 키를 두면 동시 쓰기에서 갱신이 유실된다(D5).
 * NOTE KV list 는 최종 일관성이라 방금 끝낸 면접이 목록에 바로 안 보일 수 있다. 받아들인다.
 * 지우기는 list 를 쓰지 않는다. 기록에 적힌 키를 그대로 지운다.
 */
export function kvSessionRecordStore(kv: KVNamespace): SessionRecordStore {
  return {
    findRecord: (keyId, sessionId) => kv.get<SessionRecord>(recordKey(keyId, sessionId), "json"),
    saveRecord: async (record) => {
      await kv.put(recordKey(record.keyId, record.sessionId), JSON.stringify(record));
    },
    listRecords: async (keyId) => {
      const names: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await kv.list({ prefix: recordPrefix(keyId), cursor });
        names.push(...page.keys.map((k) => k.name));
        if (page.list_complete) break;
        cursor = page.cursor;
      }
      const records = await Promise.all(names.map((n) => kv.get<SessionRecord>(n, "json")));
      return records.filter((r): r is SessionRecord => r !== null);
    },
    saveTranscript: async (keyId, transcript) => {
      const key = transcriptKey(keyId, transcript.sessionId);
      await kv.put(key, JSON.stringify(transcript));
      return key;
    },
    saveReport: async (keyId, report) => {
      const key = reportKey(keyId, report.sessionId);
      await kv.put(key, JSON.stringify(report));
      return key;
    },
    readTranscript: (key) => kv.get<SessionTranscript>(key, "json"),
    readReport: (key) => kv.get<StoredReport>(key, "json"),
    remove: async (key) => {
      if (!isRemovableKey(key)) throw new Error("원문과 리포트의 키만 지울 수 있습니다");
      await kv.delete(key);
    },
  };
}
