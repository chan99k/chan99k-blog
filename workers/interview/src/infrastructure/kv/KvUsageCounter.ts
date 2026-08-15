import type { UsageCounter } from "../../application/ports";
import { counterName, incrementCounter, readCounter, ttlUntil } from "./counters";

export function kvUsageCounter(counters: KVNamespace): UsageCounter {
  return {
    read: async (key) => ({ total: await readCounter(counters, counterName(key)) }),
    consume: async (key, retainUntil) => {
      await incrementCounter(
        counters,
        counterName(key),
        ttlUntil(retainUntil, new Date()),
      );
    },
  };
}
