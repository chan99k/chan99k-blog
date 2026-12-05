import type { KeyRecord, ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import type { InviteDirectory, KeyStore } from "../../application/ports";
import { listKeyNames } from "./counters";

/**
 * KEYS 의 키 레코드. 쓰기는 owner 레코드뿐이고 기한을 걸지 않는다. 초대 레코드는 발급 스크립트(scripts/mint-invite.mjs)가
 * 만료 90일 뒤의 기한을 붙여 쓰고(ADR-045 결정 4, 계산의 SSOT 는 domain/chat/Retention.ts 의 inviteRecordRetainUntil),
 * 워커는 다시 쓰지 않는다(ADR-049)
 */
export function kvKeyStore(keys: KVNamespace): KeyStore {
  return {
    find: (key) => keys.get<KeyRecord>(key, "json"),
    save: async (record) => {
      await keys.put(record.key, JSON.stringify(record));
    },
  };
}

/** 초대 레코드의 접두사. 발급 스크립트(scripts/mint-invite.mjs)가 `invite:<uuid>` 로 쓴다. owner 레코드는 `owner:` 다 */
const INVITE_PREFIX = "invite:";

/**
 * 운영 화면(C9K-434)의 초대 목록과 삭제. 접두사가 `invite:` 인 키만 다룬다. owner 레코드를 지우는 길은 없다.
 */
export function kvInviteDirectory(keys: KVNamespace): InviteDirectory {
  return {
    list: async () => {
      const names = await listKeyNames(keys, INVITE_PREFIX);
      const records = await Promise.all(names.map((name) => keys.get<KeyRecord>(name, "json").catch(() => null)));
      return records.filter(
        (r): r is ReviewerKeyRecord =>
          r !== null && typeof r === "object" && r.role === "reviewer" && typeof r.key === "string",
      );
    },
    remove: async (keyId) => {
      if (!keyId.startsWith(INVITE_PREFIX)) throw new Error("invite records only");
      await keys.delete(keyId);
    },
  };
}
