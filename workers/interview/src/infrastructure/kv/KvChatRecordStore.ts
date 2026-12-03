import type { ChatRecordStore } from "../../application/ports";

/** KV expiration 은 지금부터 60초 뒤보다 이를 수 없다 */
const MIN_AHEAD_SEC = 60;
const LAST_ASKED_TTL_SEC = 60;

const expirationOf = (until: Date) =>
  Math.max(Math.floor(until.getTime() / 1000), Math.floor(Date.now() / 1000) + MIN_AHEAD_SEC);

/**
 * 채팅 기록(ADR-045 결정 4). 본문은 담지 않는다. 기한이 지나면 KV 가 지운다(expiration).
 * - 턴 기록과 답하지 못한 질문: DRILLS. 소유자만 읽는 기록이 모인 곳이다(운영 화면은 조각 8)
 *   `chat-turn:<keyId>:<날짜>:<uuid>`, `unanswered:<날짜>:<uuid>`. 답하지 못한 질문의 키에는 누가 물었는지가 없다
 * - 직전 질문 시각: COUNTERS 의 `chat-last:<keyId>`. 5초 간격 검사용이라 1분이면 사라진다
 */
export function kvChatRecordStore(drills: KVNamespace, counters: KVNamespace): ChatRecordStore {
  return {
    lastAskedAt: (keyId) => counters.get(`chat-last:${keyId}`),
    markAsked: (keyId, now) =>
      counters.put(`chat-last:${keyId}`, now.toISOString(), { expirationTtl: LAST_ASKED_TTL_SEC }),
    saveTurn: (record, until) =>
      drills.put(`chat-turn:${record.keyId}:${record.date}:${crypto.randomUUID()}`, JSON.stringify(record), {
        expiration: expirationOf(until),
      }),
    saveUnanswered: (question, until) =>
      drills.put(`unanswered:${question.date}:${crypto.randomUUID()}`, JSON.stringify(question), {
        expiration: expirationOf(until),
      }),
  };
}
