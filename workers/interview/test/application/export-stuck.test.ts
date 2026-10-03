import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { exportStuck } from "../../src/application/usecases/ExportStuck";
import type { StuckRecord } from "../../src/domain/drill/StuckRecord";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";

const KEY = "owner:x";
const OTHER_KEY = "owner:y";
const YEAR_MONTH = "2026-09";

const record = (over: Partial<StuckRecord>): StuckRecord => ({
  schemaVersion: 1,
  id: "01900000-0000-7000-8000-000000000000",
  keyId: KEY,
  date: "2026-09-10",
  postSlug: "a",
  turn: 1,
  question: "질문",
  answer: "답",
  selfReport: "stuck",
  modelVerdict: "insufficient",
  modelReason: "이유",
  createdAt: "2026-09-10T00:00:00Z",
  ...over,
});

describe("ExportStuck", () => {
  it("지정한 keyId와 yearMonth에 속한 기록만, 가공 없이 그대로 돌려준다", async () => {
    const store = kvDrillStore(env.DRILLS);
    // (date, turn) 정렬 순서와 어긋나게 turn이 큰 것을 먼저 저장한다
    await store.saveStuck(record({ date: "2026-09-15", turn: 2 }));
    await store.saveStuck(record({ date: "2026-09-10", turn: 1 }));
    // 같은 keyId지만 다른 월
    await store.saveStuck(record({ date: "2026-10-01", turn: 1 }));
    // 다른 keyId, 같은 월
    await store.saveStuck(record({ keyId: OTHER_KEY, date: "2026-09-12", turn: 1 }));

    const result = await exportStuck({ drills: store }, { keyId: KEY, yearMonth: YEAR_MONTH });

    expect(result).toEqual(await kvDrillStore(env.DRILLS).listStuck(KEY, YEAR_MONTH));
  });
});
