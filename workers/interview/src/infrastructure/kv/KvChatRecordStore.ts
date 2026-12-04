import type { ChatRecordAdmin, ChatRecordStore } from "../../application/ports";
import type { ChatTurnRecord } from "../../domain/chat/ChatRecord";
import type { UnansweredQuestion } from "../../domain/chat/Unanswered";
import { listKeyNames, UUID_PATTERN } from "./counters";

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

const TURN_PREFIX = "chat-turn:";
const UNANSWERED_PREFIX = "unanswered:";
/** 키 이름의 꼬리. saveTurn 이 `<keyId>:<날짜>:<uuid>` 로 쓴다 */
const TURN_TAIL = new RegExp(`^\\d{4}-\\d{2}-\\d{2}:${UUID_PATTERN}$`);

/** 이 키가 그 초대 링크의 턴 기록인가. 접두사만 보면 `<keyId>:x` 같은 다른 링크의 키가 걸린다 */
export function isTurnOf(name: string, keyId: string): boolean {
  const prefix = `${TURN_PREFIX}${keyId}:`;
  return name.startsWith(prefix) && TURN_TAIL.test(name.slice(prefix.length));
}

const isTurnRecord = (v: unknown): v is ChatTurnRecord =>
  typeof v === "object" && v !== null && typeof (v as ChatTurnRecord).keyId === "string" && Array.isArray((v as ChatTurnRecord).cites);

const isUnanswered = (v: unknown): v is UnansweredQuestion =>
  typeof v === "object" && v !== null && typeof (v as UnansweredQuestion).week === "string" && typeof (v as UnansweredQuestion).text === "string";

/**
 * 운영 화면(조각 8, C9K-434)이 채팅 기록을 읽고 지운다. 새 키를 쓰지 않는다.
 * 읽을 수 없는 값은 건너뛴다(기한이 지나 list 와 get 사이에 사라졌거나 모양이 틀린 값).
 */
export function kvChatRecordAdmin(drills: KVNamespace): ChatRecordAdmin {
  const readAll = async <T>(prefix: string, ok: (v: unknown) => v is T): Promise<T[]> => {
    const names = await listKeyNames(drills, prefix);
    const values = await Promise.all(names.map((name) => drills.get(name, "json").catch(() => null)));
    return values.filter(ok);
  };
  return {
    listTurns: () => readAll(TURN_PREFIX, isTurnRecord),
    listUnanswered: () => readAll(UNANSWERED_PREFIX, isUnanswered),
    removeTurns: async (keyId) => {
      const names = (await listKeyNames(drills, `${TURN_PREFIX}${keyId}:`)).filter((name) => isTurnOf(name, keyId));
      await Promise.all(names.map((name) => drills.delete(name)));
      return names.length;
    },
  };
}
