import { describe, expect, it } from "vitest";
import type {
  BudgetLedger,
  ChatGateAdmin,
  ChatRecordAdmin,
  ChatSpendReader,
  InviteDirectory,
  KeyStore,
  UsageAdmin,
  UsageCounter,
} from "../../src/application/ports";
import { eraseInviteRecords, removeInvite } from "../../src/application/usecases/EraseInviteRecords";
import { readOpsSummary } from "../../src/application/usecases/ReadOpsSummary";
import type { KeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import type { ChatTurnRecord } from "../../src/domain/chat/ChatRecord";
import type { UnansweredQuestion } from "../../src/domain/chat/Unanswered";
import { AppError } from "../../src/errors";

/**
 * 운영 화면 유스케이스(C9K-434). 저장소는 메모리 가짜다(ADR-035).
 * 회수의 덮어쓰기 경쟁(ops.md)은 KV 로 재현할 수 없어 여기서 본다.
 */
const NOW = new Date("2026-12-04T03:00:00.000Z");
const A = "invite:a";
const B = "invite:b";

const invite = (key: string, extra: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key,
  tier: "sonnet",
  company: `회사 ${key}`,
  totalLimit: 15,
  expiresAt: "2026-12-20T00:00:00.000Z",
  issuedAt: "2026-11-30T00:00:00.000Z",
  firstSeenAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: "2026-12-02T00:00:00.000Z",
  ...extra,
});

const turn = (keyId: string, slugs: string[]): ChatTurnRecord => ({
  v: 1,
  keyId,
  date: "2026-12-03",
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  costKrw: 3,
  answered: true,
  cites: slugs.map((slug, i) => ({ kind: "post" as const, slug, pid: `p-x-${i}` })),
});

function world(records: KeyRecord[]) {
  const keys = new Map(records.map((r) => [r.key, r]));
  const turns: ChatTurnRecord[] = [turn(A, ["retry", "retry", "giftify"]), turn(A, ["retry"]), turn(B, ["giftify"])];
  const tallies = new Map<string, number>([
    [A, 4],
    [B, 2],
  ]);
  const gates = new Map<string, number>([
    [A, 4],
    [B, 5],
  ]);
  const unanswered: UnansweredQuestion[] = [
    { week: "2026-W48", text: "지난주 질문" },
    { week: "2026-W49", text: "나".repeat(700) },
  ];
  /** 다음 save 를 잃는다. 회수 직후 동의나 초대 확인이 회수 전 레코드로 덮어쓴 상황이다 */
  let loseSaves = 0;

  const keyStore: KeyStore = {
    find: async (key) => keys.get(key) ?? null,
    save: async (record) => {
      if (loseSaves > 0) {
        loseSaves -= 1;
        return;
      }
      keys.set(record.key, record);
    },
  };
  const invites: InviteDirectory = {
    list: async () => [...keys.values()].filter((r): r is ReviewerKeyRecord => r.role === "reviewer"),
    remove: async (key) => void keys.delete(key),
  };
  const chatRecords: ChatRecordAdmin = {
    listTurns: async () => [...turns],
    listUnanswered: async () => [...unanswered],
    removeTurns: async (keyId) => {
      const before = turns.length;
      for (let i = turns.length - 1; i >= 0; i--) if (turns[i].keyId === keyId) turns.splice(i, 1);
      return before - turns.length;
    },
  };
  const usage: UsageCounter = {
    read: async (key) => ({ total: tallies.get(key) ?? 0 }),
    consume: async () => "r",
    release: async () => undefined,
  };
  const usageAdmin: UsageAdmin = {
    clear: async (key) => {
      const n = tallies.get(key) ?? 0;
      tallies.delete(key);
      return n;
    },
  };
  const gate: ChatGateAdmin = {
    used: async (key) => gates.get(key) ?? 0,
    reset: async (key) => void gates.delete(key),
  };
  const budget: BudgetLedger = { spent: async () => 125, accrue: async () => undefined };
  const chatSpend: ChatSpendReader = { spent: async () => 812.5 };

  return {
    keys,
    turns,
    tallies,
    gates,
    deps: { keys: keyStore, invites, chatRecords, usage, usageAdmin, gate, budget, chatSpend },
    loseNextSaves: (n: number) => {
      loseSaves = n;
    },
  };
}

describe("readOpsSummary", () => {
  it("만료 + 하루(+ 한 시간)가 지난 초대는 KV 집계를 list 로 세지 않고 줄의 값만 쓴다 (C9K-471, 경계값)", async () => {
    const day = 86_400_000;
    const expiresAt = new Date(NOW.getTime() - day - 3_600_000).toISOString();
    const justInside = new Date(NOW.getTime() - day - 3_600_000 + 1).toISOString();
    const w = world([invite(A, { expiresAt }), invite(B, { expiresAt: justInside })]);
    const reads: string[] = [];
    const deps = {
      ...w.deps,
      usage: { ...w.deps.usage, read: async (k: string) => (reads.push(k), w.deps.usage.read(k)) },
    };
    const summary = await readOpsSummary(deps, NOW);
    expect(reads).toEqual([B]);
    const a = summary.invites.find((i) => i.keyId === A)!;
    expect(a.used).toBe(w.gates.get(A) ?? 0);
    expect(a.status).toBe("expired");
  });

  it("이번 달은 한국 시간 달이다. 말일 15:00 UTC 부터 다음 달로 보인다 (C9K-471, 경계값)", async () => {
    const w = world([invite(A)]);
    expect((await readOpsSummary(w.deps, new Date("2026-11-30T14:59:59.000Z"))).month).toBe("2026-11");
    expect((await readOpsSummary(w.deps, new Date("2026-11-30T15:00:00.000Z"))).month).toBe("2026-12");
  });

  it("두 몫의 지출과 상한, 링크별 남은 질문 수, 인용된 글을 센다", async () => {
    const w = world([invite(A), invite(B, { issuedAt: "2026-12-01T00:00:00.000Z" }), { role: "owner", key: "owner:me", tier: "sonnet" }]);
    const summary = await readOpsSummary(w.deps, NOW);

    expect(summary.month).toBe("2026-12");
    expect(summary.spend).toEqual({
      chat: { spentKrw: 812.5, budgetKrw: 10000 },
      interview: { spentKrw: 125, budgetKrw: 5000 },
      totalBudgetKrw: 15000,
    });
    // 최근 발급이 먼저다. owner 레코드는 목록에 없다
    expect(summary.invites.map((i) => i.keyId)).toEqual([B, A]);
    // 사용 수는 KV 집계와 줄 가운데 큰 쪽이다
    expect(summary.invites[0]).toMatchObject({ keyId: B, used: 5, remaining: 10, chatTurns: 1 });
    expect(summary.invites[1]).toMatchObject({ keyId: A, used: 4, remaining: 11, chatTurns: 2, chatCostKrw: 6 });
    // 한 턴이 같은 글을 여러 번 인용해도 하나로 센다
    expect(summary.invites[1].topCited).toEqual([
      { kind: "post", slug: "retry", turns: 2 },
      { kind: "post", slug: "giftify", turns: 1 },
    ]);
    expect(summary.topCited).toEqual([
      { kind: "post", slug: "giftify", turns: 2 },
      { kind: "post", slug: "retry", turns: 2 },
    ]);
  });

  it("상태는 회수, 만료, 소진 순으로 판정한다", async () => {
    const w = world([
      invite(A, { revoked: true, expiresAt: "2026-01-01T00:00:00.000Z" }),
      invite(B, { expiresAt: "2026-12-01T00:00:00.000Z" }),
      invite("invite:c", { totalLimit: 3 }),
      invite("invite:d"),
    ]);
    w.tallies.set("invite:c", 3);
    const byKey = Object.fromEntries((await readOpsSummary(w.deps, NOW)).invites.map((i) => [i.keyId, i]));
    expect(byKey[A].status).toBe("revoked");
    expect(byKey[B].status).toBe("expired");
    expect(byKey["invite:c"]).toMatchObject({ status: "exhausted", remaining: 0 });
    expect(byKey["invite:d"].status).toBe("active");
  });

  it("답하지 못한 질문은 최근 주가 먼저이고 500자까지만 나간다", async () => {
    const { unanswered } = await readOpsSummary(world([]).deps, NOW);
    expect(unanswered.map((q) => q.week)).toEqual(["2026-W49", "2026-W48"]);
    expect([...unanswered[0].text]).toHaveLength(500);
  });

  it("장부와 줄 바인딩이 없으면 채팅 몫은 null 이고 사용 수는 KV 집계만 본다", async () => {
    const w = world([invite(B)]);
    const summary = await readOpsSummary({ ...w.deps, gate: undefined, chatSpend: undefined }, NOW);
    expect(summary.spend.chat.spentKrw).toBeNull();
    expect(summary.invites[0]).toMatchObject({ used: 2, remaining: 13 });
  });
});

describe("eraseInviteRecords", () => {
  it("이 링크의 턴 기록, 집계, 줄을 지우고 방문 기록과 다른 링크는 남긴다", async () => {
    const w = world([invite(A, { consent: { transferAt: "t", recordsAt: "r" } }), invite(B)]);
    const result = await eraseInviteRecords(w.deps, { keyId: A });

    expect(result).toEqual({ keyId: A, revoked: true, removed: { chatTurns: 2, tallies: 4, gate: "reset" } });
    expect(w.keys.get(A)).toEqual(invite(A, { consent: { transferAt: "t", recordsAt: "r" }, revoked: true }));
    expect(w.keys.get(B)).toEqual(invite(B));
    expect(w.turns.map((t) => t.keyId)).toEqual([B]);
    expect(w.tallies.get(B)).toBe(2);
    expect(w.gates.get(B)).toBe(5);
    expect(w.gates.has(A)).toBe(false);
  });

  it("줄을 먼저 비우고 턴 기록과 집계를 지운다. 처리 중이던 턴은 줄이 비워진 것을 보고 기록을 쓰지 않는다 (C9K-471)", async () => {
    const w = world([invite(A)]);
    const order: string[] = [];
    const deps = {
      ...w.deps,
      gate: { ...w.deps.gate, reset: async (k: string) => (order.push("gate"), w.deps.gate.reset(k)) },
      chatRecords: { ...w.deps.chatRecords, removeTurns: async (k: string) => (order.push("turns"), w.deps.chatRecords.removeTurns(k)) },
      usageAdmin: { clear: async (k: string) => (order.push("tallies"), w.deps.usageAdmin.clear(k)) },
    };
    await eraseInviteRecords(deps, { keyId: A });
    expect(order).toEqual(["gate", "turns", "tallies", "turns"]);
  });

  it("지우는 도중에 쓰인 턴 기록(줄을 비우기 직전에 끝난 턴)은 두 번째 지우기가 지운다 (C9K-471)", async () => {
    const w = world([invite(A), invite(B)]);
    let first = true;
    const deps = {
      ...w.deps,
      chatRecords: {
        ...w.deps.chatRecords,
        removeTurns: async (k: string) => {
          const n = await w.deps.chatRecords.removeTurns(k);
          if (first) {
            first = false;
            // 줄을 비우기 직전에 잠금을 푼 턴이 이제야 기록을 쓴다
            w.turns.push({ ...w.turns.find((t) => t.keyId === B)!, keyId: A });
          }
          return n;
        },
      },
    };
    const result = await eraseInviteRecords(deps, { keyId: A });
    expect(w.turns.map((t) => t.keyId)).toEqual([B]);
    expect(result.removed.chatTurns).toBe(3);
  });

  it("회수가 덮어쓰기로 사라지면 다시 얹는다(ops.md)", async () => {
    const w = world([invite(A)]);
    w.loseNextSaves(1);
    const result = await eraseInviteRecords(w.deps, { keyId: A });
    expect(result.revoked).toBe(true);
    expect((w.keys.get(A) as ReviewerKeyRecord).revoked).toBe(true);
  });

  it("첫 회수가 확인되지 않으면 아무것도 지우지 않고 409 로 멈춘다(회수 없이 지우지 않는다)", async () => {
    const w = world([invite(A)]);
    w.loseNextSaves(2);
    await expect(eraseInviteRecords(w.deps, { keyId: A })).rejects.toMatchObject({
      code: "REVOKE_UNCONFIRMED",
      status: 409,
    });
    expect(w.turns.filter((t) => t.keyId === A)).toHaveLength(2);
    expect(w.tallies.get(A)).toBe(4);
    expect(w.gates.get(A)).toBe(4);
    expect((w.keys.get(A) as ReviewerKeyRecord).revoked).toBeUndefined();
  });

  it("첫 회수는 확인됐지만 지운 뒤 회수가 덮이면 revoked:false 로 알린다", async () => {
    const w = world([invite(A)]);
    // 지우는 도중 동의나 초대 확인이 회수 전 레코드로 덮어쓴 상황. 다시 얹는 쓰기도 두 번 잃는다
    const removeTurns = w.deps.chatRecords.removeTurns;
    w.deps.chatRecords.removeTurns = async (keyId) => {
      w.keys.set(A, invite(A));
      w.loseNextSaves(2);
      return removeTurns(keyId);
    };
    const result = await eraseInviteRecords(w.deps, { keyId: A });
    expect(result.revoked).toBe(false);
    expect(result.removed.chatTurns).toBe(2);
  });

  it("줄 바인딩이 없으면 줄은 unavailable 로 알리고 나머지는 지운다", async () => {
    const w = world([invite(A)]);
    const result = await eraseInviteRecords({ ...w.deps, gate: undefined }, { keyId: A });
    expect(result.removed).toEqual({ chatTurns: 2, tallies: 4, gate: "unavailable" });
  });

  it("없는 초대와 owner 레코드는 INVITE_NOT_FOUND 이고 아무것도 지우지 않는다", async () => {
    const w = world([{ role: "owner", key: A, tier: "sonnet" }]);
    await expect(eraseInviteRecords(w.deps, { keyId: A })).rejects.toMatchObject({ code: "INVITE_NOT_FOUND", status: 404 });
    await expect(eraseInviteRecords(w.deps, { keyId: "invite:none" })).rejects.toBeInstanceOf(AppError);
    expect(w.turns).toHaveLength(3);
    expect(w.tallies.get(A)).toBe(4);
  });
});

describe("removeInvite", () => {
  it("이용 기록과 초대 레코드를 지우고 다른 링크는 남긴다", async () => {
    const w = world([invite(A), invite(B)]);
    const result = await removeInvite(w.deps, { keyId: A });
    expect(result).toMatchObject({ keyId: A, recordRemoved: true, removed: { chatTurns: 2, tallies: 4 } });
    expect(w.keys.has(A)).toBe(false);
    expect(w.keys.get(B)).toEqual(invite(B));
  });

  it("회수가 확인되지 않으면 초대 레코드도 지우지 않는다", async () => {
    const w = world([invite(A)]);
    w.loseNextSaves(2);
    await expect(removeInvite(w.deps, { keyId: A })).rejects.toMatchObject({ code: "REVOKE_UNCONFIRMED" });
    expect(w.keys.has(A)).toBe(true);
    expect(w.turns.filter((t) => t.keyId === A)).toHaveLength(2);
  });
});
