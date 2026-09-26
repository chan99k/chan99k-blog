import type { DrillStore } from "../../application/ports";
import type { Drill } from "../../domain/drill/Drill";
import type { DrillCursor } from "../../domain/drill/DrillCursor";
import type { StuckRecord } from "../../domain/drill/StuckRecord";

// 턴을 두 자리로 채워 키 정렬이 (date, turn) 정렬과 같아지게 한다. 드릴은 최대 5턴이다.
const stuckKey = (r: Pick<StuckRecord, "keyId" | "date" | "turn">) =>
  `stuck:${r.keyId}:${r.date}:${String(r.turn).padStart(2, "0")}`;

/**
 * DRILLS 네임스페이스 어댑터. 어떤 put에도 expirationTtl을 주지 않는다(P2).
 * 월 목록은 접두사 list로 만든다. 인덱스 키를 두면 동시 쓰기에서 갱신이 유실된다(D5).
 */
export function kvDrillStore(drills: KVNamespace): DrillStore {
  return {
    findDrill: (keyId, date) => drills.get<Drill>(`drill:${keyId}:${date}`, "json"),
    saveDrill: async (drill) => {
      await drills.put(`drill:${drill.keyId}:${drill.date}`, JSON.stringify(drill));
    },
    saveStuck: async (record) => {
      await drills.put(stuckKey(record), JSON.stringify(record));
    },
    // NOTE KV list는 최종 일관성이라 몇 초 전에 쓴 기록이 export에서 빠질 수 있다. 받아들인다.
    listStuck: async (keyId, yearMonth) => {
      const names: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await drills.list({ prefix: `stuck:${keyId}:${yearMonth}`, cursor });
        names.push(...page.keys.map((k) => k.name));
        if (page.list_complete) break;
        cursor = page.cursor;
      }
      names.sort();
      const records = await Promise.all(names.map((n) => drills.get<StuckRecord>(n, "json")));
      return records.filter((r): r is StuckRecord => r !== null);
    },
    findCursor: (keyId) => drills.get<DrillCursor>(`cursor:${keyId}`, "json"),
    saveCursor: async (keyId, cursor) => {
      await drills.put(`cursor:${keyId}`, JSON.stringify(cursor));
    },
  };
}
