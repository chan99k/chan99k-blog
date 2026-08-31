import type { UsageCounter } from "../../application/ports";
import { addTally, countTally, removeTally, tallyPrefix, ttlUntil } from "./counters";

export function kvUsageCounter(counters: KVNamespace): UsageCounter {
  return {
    read: async (key) => ({ total: await countTally(counters, tallyPrefix(key)) }),
    consume: (key, retainUntil) =>
      addTally(counters, tallyPrefix(key), ttlUntil(retainUntil, new Date())),
    release: (receipt) => removeTally(counters, receipt),
  };
}
