import type { ChatRecordStore } from "../../application/ports";

/** KV expiration 은 지금부터 60초 뒤보다 이를 수 없다 */
const MIN_AHEAD_SEC = 60;

const expirationOf = (until: Date) =>
  Math.max(Math.floor(until.getTime() / 1000), Math.floor(Date.now() / 1000) + MIN_AHEAD_SEC);

/**
 * 채팅 기록(ADR-045 결정 4). 본문은 담지 않는다. 기한이 지나면 KV 가 지운다(expiration).
 * 턴 기록과 답하지 못한 질문은 DRILLS 에 둔다. 소유자만 읽는 기록이 모인 곳이다(운영 화면은 조각 8).
 * `chat-turn:<keyId>:<날짜>:<uuid>`, `unanswered:<ISO 주>:<uuid>`. 답하지 못한 질문의 키에는 누가 물었는지도, 일 단위 날짜도 없다.
 * 5초 간격과 처리 중 잠금은 KV 가 아니라 ChatKeyGate(Durable Object)가 한다.
 */
export function kvChatRecordStore(drills: KVNamespace): ChatRecordStore {
  return {
    saveTurn: (record, until) =>
      drills.put(`chat-turn:${record.keyId}:${record.date}:${crypto.randomUUID()}`, JSON.stringify(record), {
        expiration: expirationOf(until),
      }),
    saveUnanswered: (question, until) =>
      drills.put(`unanswered:${question.week}:${crypto.randomUUID()}`, JSON.stringify(question), {
        expiration: expirationOf(until),
      }),
  };
}
