import type { UsageCounter } from "../../application/ports";
import { addTally, countTally, tallyPrefix, ttlUntil } from "./counters";

export function kvUsageCounter(counters: KVNamespace): UsageCounter {
  return {
    read: async (key) => ({ total: await countTally(counters, tallyPrefix(key)) }),
    consume: async (key, retainUntil) => {
      await addTally(counters, tallyPrefix(key), ttlUntil(retainUntil, new Date()));
    },
  };
}
