import type { KeyRecord } from "../../domain/access/KeyRecord";
import { inviteRecordRetainUntil } from "../../domain/chat/Retention";
import type { KeyStore } from "../../application/ports";

/** KV expiration 은 지금부터 60초 뒤보다 이를 수 없다 */
const MIN_AHEAD_SEC = 60;

export function kvKeyStore(keys: KVNamespace): KeyStore {
  return {
    find: (key) => keys.get<KeyRecord>(key, "json"),
    // 초대 레코드는 만료 90일 뒤에 KV 가 지운다(ADR-045 결정 4). 만료 판정은 여전히 expiresAt 이 하고,
    // 지우는 시각이 만료보다 90일 늦어서 만료된 링크는 그동안 "만료됨"으로 보인다.
    // owner 레코드에는 기한을 걸지 않는다.
    save: async (record) => {
      if (record.role !== "reviewer") {
        await keys.put(record.key, JSON.stringify(record));
        return;
      }
      const until = inviteRecordRetainUntil(record.expiresAt, new Date());
      const expiration = Math.max(Math.floor(until.getTime() / 1000), Math.floor(Date.now() / 1000) + MIN_AHEAD_SEC);
      await keys.put(record.key, JSON.stringify(record), { expiration });
    },
  };
}
