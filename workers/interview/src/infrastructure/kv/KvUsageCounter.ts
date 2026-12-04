import type { UsageAdmin, UsageCounter } from "../../application/ports";
import { addTally, countTally, isTallyOf, listKeyNames, removeTally, tallyPrefix, ttlUntil } from "./counters";

export function kvUsageCounter(counters: KVNamespace): UsageCounter {
  return {
    read: async (key) => ({ total: await countTally(counters, tallyPrefix(key)) }),
    consume: (key, retainUntil) =>
      addTally(counters, tallyPrefix(key), ttlUntil(retainUntil, new Date())),
    release: (receipt) => removeTally(counters, receipt),
  };
}

/**
 * 초대 링크 하나의 집계를 지운다(운영 화면, C9K-434). 전역 월 예산(budget:)은 다른 접두사라 건드리지 않는다.
 * 환불(release)과 달리 접두사에서 지운다. 운영자의 지우기는 그 링크의 키를 남김없이 지우는 것이 목적이라서다.
 * 방금 쓴 키를 list 가 못 볼 수 있어 하나쯤 남을 수 있다. 그 키도 기한(만료 + 1일)에 사라진다
 */
export function kvUsageAdmin(counters: KVNamespace): UsageAdmin {
  return {
    clear: async (key) => {
      const names = (await listKeyNames(counters, tallyPrefix(key))).filter((name) => isTallyOf(name, key));
      await Promise.all(names.map((name) => counters.delete(name)));
      return names.length;
    },
  };
}
