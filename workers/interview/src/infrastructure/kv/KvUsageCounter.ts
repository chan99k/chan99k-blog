import type { UsageWindow } from "../../domain/access/UsagePolicy";
import type { UsageCounter } from "../../application/ports";
import { counterName, readCounter, incrementCounter, WINDOW_TTL_SEC } from "./counters";

export function kvUsageCounter(counters: KVNamespace): UsageCounter {
  return {
    read: async (key, now) => ({
      day: await readCounter(counters, counterName("day", key, now)),
      month: await readCounter(counters, counterName("month", key, now)),
    }),
    consume: async (key, windows: UsageWindow[], now) => {
      for (const window of windows) {
        await incrementCounter(counters, counterName(window, key, now), WINDOW_TTL_SEC[window]);
      }
    },
  };
}
