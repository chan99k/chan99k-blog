import type { KeyRecord } from "../../domain/access/KeyRecord";
import type { KeyStore } from "../../application/ports";

export function kvKeyStore(keys: KVNamespace): KeyStore {
  return {
    find: (key) => keys.get<KeyRecord>(key, "json"),
    // 레코드에는 TTL을 걸지 않는다 — 만료 판정은 expiresAt이 하고, 레코드가 사라지면
    // "만료됨"이 아니라 "유효하지 않은 링크"로 보여 원인 파악이 어려워진다.
    save: async (record) => {
      await keys.put(record.key, JSON.stringify(record));
    },
  };
}
