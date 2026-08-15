import type { KeyRecord } from "../../domain/access/KeyRecord";
import type { KeyStore } from "../../application/ports";

export function kvKeyStore(keys: KVNamespace): KeyStore {
  return {
    find: (key) => keys.get<KeyRecord>(key, "json"),
  };
}
