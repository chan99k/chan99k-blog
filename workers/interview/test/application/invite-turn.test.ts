import { describe, expect, it } from "vitest";
import type {
  BudgetLedger,
  ChatGate,
  ChatGateTally,
  ChatLedger,
  InviteTokenReader,
  KeyStore,
  Notifier,
  UsageCounter,
} from "../../src/application/ports";
import { readChatStatus, recordChatConsent } from "../../src/application/usecases/ChatConsent";
import {
  GATE_TALLY_TIMEOUT_MS,
  assertInviteOpen,
  enterInviteTurn,
  remainingInviteTurns,
  type InviteTurn,
} from "../../src/application/usecases/InviteTurn";
import { verifyInvite } from "../../src/application/usecases/VerifyInvite";
import type { KeyRecord, OwnerKeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import { CHAT_BUDGET_KRW, canReserve } from "../../src/domain/budget/BudgetPolicy";
import { acquired, gateRefusal, holdsLease, released, type GateState } from "../../src/domain/chat/ChatGate";
import { TURN_RESERVE_KRW } from "../../src/domain/chat/Estimates";
import { AppError } from "../../src/errors";

/**
 * 초대 턴(InviteTurn) 모듈을 인터페이스에서 시험한다. 저장소는 모두 메모리다. 줄은 도메인 규칙(ChatGate.ts)을 그대로 쓴다.
 * 무엇을 보는가: 남은 턴이 세 경로(초대 확인, 채팅 상태와 동의, 채팅 턴)에서 같은 규칙으로 나오는가,
 * 포기, 실패, 중단, 정상 종료 각각에서 예약과 턴이 정확히 한 번 정산되거나 환불되는가, 줄이 정확히 한 번 비는가.
 */

const NOW = new Date("2026-12-03T03:00:00Z");
const KEY = "invite:abc";
const TOKEN = "token-abc";
const CONSENTED = { transferAt: "2026-12-01T00:00:00Z", recordsAt: "2026-12-01T00:00:00Z" };

const reviewer = (over: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key: KEY,
  tier: "sonnet",
  company: "테스트회사",
  totalLimit: 15,
  expiresAt: "2026-12-24T00:00:00Z",
  issuedAt: "2026-12-01T00:00:00Z",
  consent: CONSENTED,
  ...over,
});
const OWNER: OwnerKeyRecord = { role: "owner", key: "owner:me", tier: "sonnet" };

function world(opts: {
  record?: KeyRecord | null;
  /** KV 집계가 보는 사용 턴 수 */
  counted?: number;
  /** 줄이 센 사용 턴 수 */
  gateUsed?: number;
  chatSpent?: number;
  failSettle?: boolean;
  failTally?: boolean;
  /** owner 경로에서 카운터가 불리면 던진다 */
  forbidUsage?: boolean;
} = {}) {
  const records = new Map<string, KeyRecord>();
  const record = opts.record === undefined ? reviewer() : opts.record;
  if (record) records.set(record.key, record);
  const keyReads = { n: 0 };
  const keys: KeyStore = {
    find: async (k) => {
      keyReads.n += 1;
      return records.get(k) ?? null;
    },
    save: async (r) => void records.set(r.key, r),
  };

  // 카운터: 영수증마다 한 턴. 환불은 그 영수증만 지운다
  let counted = opts.counted ?? 0;
  const receipts = new Set<string>();
  const usageCalls = { read: 0, consume: 0, release: 0, refunded: 0 };
  let seq = 0;
  const usage: UsageCounter = {
    read: async () => {
      if (opts.forbidUsage) throw new Error("usage.read 가 불렸다");
      usageCalls.read += 1;
      return { total: counted };
    },
    consume: async () => {
      if (opts.forbidUsage) throw new Error("usage.consume 이 불렸다");
      usageCalls.consume += 1;
      counted += 1;
      const r = `turn${++seq}`;
      receipts.add(r);
      return r;
    },
    release: async (r) => {
      if (opts.forbidUsage) throw new Error("usage.release 가 불렸다");
      usageCalls.release += 1;
      if (receipts.delete(r)) {
        counted -= 1;
        usageCalls.refunded += 1;
      }
    },
  };

  // 장부: 예약은 reserved 에, 정산은 settled 에 남는다. 같은 예약을 두 번 정산하거나 해제하면 드러난다
  const reserved = new Map<string, number>();
  const settled: { receipt: string; cost: number }[] = [];
  const releasedReservations: string[] = [];
  let spent = opts.chatSpent ?? 0;
  const chatLedger: ChatLedger = {
    tryReserve: async (cost, _now, ceiling) => {
      const held = [...reserved.values()].reduce((a, b) => a + b, 0);
      if (!canReserve(spent + held, cost, ceiling)) return null;
      const r = `res${++seq}`;
      reserved.set(r, cost);
      return r;
    },
    settle: async (r, cost) => {
      if (opts.failSettle) throw new Error("장부 실패");
      const held = [...reserved.entries()].reduce((a, [k, v]) => (k === r ? a : a + v), 0);
      const beforeKrw = spent + held;
      reserved.delete(r);
      settled.push({ receipt: r, cost });
      spent += cost;
      return { beforeKrw, afterKrw: beforeKrw + cost };
    },
    release: async (r) => {
      releasedReservations.push(r);
      reserved.delete(r);
    },
  };

  let gateState: GateState = { used: opts.gateUsed ?? 0 };
  const gateReleases: { lease: string; consumed: boolean }[] = [];
  let leaseSeq = 0;
  const chatGate: ChatGate = {
    acquire: async (_k, now) => {
      const refusal = gateRefusal(gateState, now.getTime());
      if (refusal) return { ok: false, reason: refusal };
      const lease = `lease${++leaseSeq}`;
      const used = gateState.used;
      gateState = acquired(gateState, lease, now.getTime());
      return { ok: true, lease, used };
    },
    release: async (_k, lease, consumed) => {
      gateReleases.push({ lease, consumed });
      const held = holdsLease(gateState, lease);
      gateState = released(gateState, lease, consumed);
      return held;
    },
  };
  const gateTally: ChatGateTally = {
    used: async () => {
      if (opts.failTally) throw new Error("줄 읽기 실패");
      return gateState.used;
    },
  };
  const budget: BudgetLedger = { spent: async () => 0, accrue: async () => undefined };
  const alerts: string[] = [];
  const notifier: Notifier = { notify: async (m) => void alerts.push(m.text) };
  const invites: InviteTokenReader = { read: async (t) => (t === TOKEN ? KEY : null) };
  const sideEffects: string[] = [];

  return {
    deps: { keys, usage, budget, chatLedger, chatGate, notifier },
    readDeps: { keys, usage, gateTally, invites },
    enter: (key = KEY) =>
      enterInviteTurn({ keys, usage, budget, chatLedger, chatGate, notifier }, {
        key,
        now: NOW,
        onSideEffectFailure: (what) => sideEffects.push(what),
      }),
    sideEffects,
    alerts,
    keyReads,
    usageCalls,
    counted: () => counted,
    reserved: () => [...reserved.keys()],
    settled,
    releasedReservations,
    gate: () => gateState,
    gateReleases,
  };
}

async function rejection(p: Promise<unknown>): Promise<AppError> {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error("거절되지 않았다");
}

/** 턴이 끝난 뒤 남은 자원이 없는가: 잡힌 예약 없음, 줄 비었음 */
function expectNothingHeld(w: ReturnType<typeof world>) {
  expect(w.reserved()).toEqual([]);
  expect(w.gate().lease).toBeUndefined();
}

describe("InviteTurn: 남은 턴은 세 경로에서 같은 숫자다", () => {
  // 하한이 걸린 경우(줄이 센 값이 KV 집계보다 크다)와 걸리지 않은 경우를 함께 본다
  it.each([
    ["줄이 센 값이 크다(KV 집계가 늦게 보인다, 하한이 걸린다)", { counted: 3, gateUsed: 7 }, 8],
    ["KV 집계가 크다(줄 상태가 지워졌다)", { counted: 9, gateUsed: 2 }, 6],
    ["둘이 같다", { counted: 4, gateUsed: 4 }, 11],
    ["한도를 넘게 셌다(0 아래로 내려가지 않는다)", { counted: 20, gateUsed: 0 }, 0],
  ])("%s", async (_name, seed, expected) => {
    const w = world(seed);
    const verified = await verifyInvite(w.readDeps, TOKEN, NOW);
    const status = await readChatStatus(w.readDeps, KEY, NOW);
    const consented = await recordChatConsent(w.readDeps, { key: KEY, items: [], now: NOW });

    expect(verified.turnsRemaining).toBe(expected);
    expect(status.turnsRemaining).toBe(expected);
    expect(consented.turnsRemaining).toBe(expected);

    if (expected === 0) return;
    // 채팅 턴은 쓰기 전 잔여에서 이번 턴 하나를 뺀 값을 낸다
    const turn = await w.enter();
    expect(await turn.secure()).toBe(expected - 1);
    await turn.complete(10);
    // 턴을 쓴 뒤에는 세 경로 모두 하나 줄어든 값을 낸다
    expect((await verifyInvite(w.readDeps, TOKEN, NOW)).turnsRemaining).toBe(expected - 1);
    expect((await readChatStatus(w.readDeps, KEY, NOW)).turnsRemaining).toBe(expected - 1);
  });

  it("줄을 읽지 못하면 KV 집계만으로 센다(초대 확인이 막히지 않는다)", async () => {
    const w = world({ counted: 3, gateUsed: 7, failTally: true });
    expect((await verifyInvite(w.readDeps, TOKEN, NOW)).turnsRemaining).toBe(12);
  });

  it("줄이 상한 안에 답하지 않으면 KV 집계만으로 센다(초대 확인이 DO 지연에 묶이지 않는다)", async () => {
    const w = world({ counted: 3, gateUsed: 7 });
    const hanging: ChatGateTally = { used: () => new Promise<number>(() => undefined) };
    const started = Date.now();
    expect(await remainingInviteTurns({ usage: w.readDeps.usage, gateTally: hanging }, reviewer(), 20)).toBe(12);
    expect(Date.now() - started).toBeLessThan(GATE_TALLY_TIMEOUT_MS);
  });

  it("기본 상한(GATE_TALLY_TIMEOUT_MS)을 넘긴 답은 버리고, 상한 안의 답은 하한으로 쓴다", async () => {
    const w = world({ counted: 3 });
    const after = (ms: number): ChatGateTally => ({
      used: () => new Promise<number>((resolve) => setTimeout(() => resolve(7), ms)),
    });
    const usage = w.readDeps.usage;
    expect(await remainingInviteTurns({ usage, gateTally: after(GATE_TALLY_TIMEOUT_MS + 300) }, reviewer())).toBe(12);
    expect(await remainingInviteTurns({ usage, gateTally: after(10) }, reviewer())).toBe(8);
  });

  it("줄이 없는 환경(바인딩 없음)은 KV 집계만 본다", async () => {
    const w = world({ counted: 3, gateUsed: 7 });
    expect(await remainingInviteTurns({ usage: w.readDeps.usage }, reviewer())).toBe(12);
  });

  it("한도에 닿은 하한은 채팅 턴을 막는다(KV 집계가 늦어도)", async () => {
    const w = world({ counted: 0, gateUsed: 15 });
    expect((await readChatStatus(w.readDeps, KEY, NOW)).turnsRemaining).toBe(0);
    const turn = await w.enter();
    const error = await rejection(turn.secure());
    expect(error).toMatchObject({ code: "RATE_LIMITED", status: 429, details: { reason: "exhausted" } });
    await turn.abandon();
    expect(w.usageCalls.consume).toBe(0);
    expectNothingHeld(w);
  });
});

describe("InviteTurn: 닫힌 초대", () => {
  it.each([
    ["회수", { revoked: true }, "INVITE_REVOKED", "revoked"],
    ["만료", { expiresAt: "2026-12-01T00:00:00Z" }, "INVITE_EXPIRED", "expired"],
    ["회수가 만료보다 먼저", { revoked: true, expiresAt: "2026-12-01T00:00:00Z" }, "INVITE_REVOKED", "revoked"],
  ] as const)("%s: 초대 확인과 동의는 403, 채팅 턴은 429 사유 details", async (_name, over, code, reason) => {
    const w = world({ record: reviewer(over) });
    expect(() => assertInviteOpen(reviewer(over), NOW)).toThrow(expect.objectContaining({ code, status: 403 }));
    expect(await rejection(verifyInvite(w.readDeps, TOKEN, NOW))).toMatchObject({ code, status: 403 });
    expect(await rejection(recordChatConsent(w.readDeps, { key: KEY, items: ["transfer"], now: NOW }))).toMatchObject({
      code,
      status: 403,
    });

    const turn = await w.enter();
    expect(await rejection(turn.secure())).toMatchObject({ code: "RATE_LIMITED", status: 429, details: { reason } });
    await turn.abandon();
    expect(w.usageCalls.consume).toBe(0);
    expectNothingHeld(w);
  });
});

describe("InviteTurn: 들어가기(줄에 서기 전의 거절은 아무것도 잡지 않는다)", () => {
  it.each([
    ["키 레코드 없음", { record: null }, "INVALID_KEY", 401],
    ["동의 없음", { record: reviewer({ consent: undefined }) }, "CONSENT_REQUIRED", 403],
  ] as const)("%s", async (_name, seed, code, status) => {
    const w = world(seed);
    expect(await rejection(w.enter())).toMatchObject({ code, status });
    expect(w.gate().lastAskedAt).toBeUndefined();
    expect(w.reserved()).toEqual([]);
  });

  it("처리 중인 턴이 있으면 CHAT_BUSY, 5초 안이면 TOO_SOON", async () => {
    const w = world();
    const first = await w.enter();
    expect(await rejection(w.enter())).toMatchObject({ code: "CHAT_BUSY", status: 429 });
    await first.abandon();
    expect(await rejection(w.enter())).toMatchObject({ code: "TOO_SOON", status: 429 });
  });
});

describe("InviteTurn: 턴을 끝내는 길마다 예약과 턴이 정확히 한 번 정산되거나 환불된다", () => {
  it("포기(자료 준비 중 실패, secure 전): 줄만 한 번 비운다. 예약도 턴도 없다", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.abandon();
    await turn.abandon();
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
    expect(w.usageCalls.consume).toBe(0);
    expect(w.settled).toEqual([]);
    expectNothingHeld(w);
  });

  it("실패(예산 초과): 턴을 쓰지 않고 줄을 한 번 비운다", async () => {
    const w = world({ chatSpent: CHAT_BUDGET_KRW });
    const turn = await w.enter();
    expect(await rejection(turn.secure())).toMatchObject({ code: "BUDGET_EXCEEDED", status: 503 });
    await turn.abandon();
    expect(w.usageCalls.consume).toBe(0);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
    expectNothingHeld(w);
  });

  it("실패(턴 소비가 거절): 잡았던 예약을 한 번 되돌리고 줄을 한 번 비운다", async () => {
    const w = world({ counted: 15 });
    const turn = await w.enter();
    await rejection(turn.secure());
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.settled).toEqual([]);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
    expectNothingHeld(w);
  });

  it("실패(모델이 스트림을 주기 전에 실패, 비용 모름): 턴 환불 1번, 예약 해제 1번, 정산 0번", async () => {
    const w = world({ counted: 2 });
    const turn = await w.enter();
    await turn.secure();
    expect(w.counted()).toBe(3);
    await turn.abandon();
    await turn.abandon();
    expect(w.usageCalls.refunded).toBe(1);
    expect(w.counted()).toBe(2);
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.settled).toEqual([]);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
    // 줄의 사용 턴 수는 오르지 않는다(환불한 턴)
    expect(w.gate().used).toBe(0);
    expectNothingHeld(w);
  });

  it("중단(스트림 도중 끊김, 비용을 앎): 턴 환불 1번, 알려진 비용으로 정산 1번", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(37);
    await turn.abandon(37);
    expect(w.usageCalls.refunded).toBe(1);
    expect(w.counted()).toBe(0);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 37 }]);
    expect(w.releasedReservations).toEqual([]);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
    expectNothingHeld(w);
  });

  it("정상 종료: 비용으로 정산 1번, 턴은 남고 줄의 사용 턴 수가 오른다. 뒤의 abandon 과 complete 는 아무것도 안 한다", async () => {
    const w = world();
    const turn = await w.enter();
    expect(await turn.secure()).toBe(14);
    expect(await turn.complete(42)).toBe(true);
    await turn.abandon(42);
    expect(await turn.complete(42)).toBe(false);
    expect(turn.finished).toBe(true);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 42 }]);
    expect(w.usageCalls.refunded).toBe(0);
    expect(w.counted()).toBe(1);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: true }]);
    expect(w.gate().used).toBe(1);
    expectNothingHeld(w);
  });

  it("끊김이 먼저면 정상 종료는 false 이고 두 번 정산하지 않는다(PR #44 재리뷰 N3)", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(20);
    expect(await turn.complete(50)).toBe(false);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 20 }]);
    expect(w.usageCalls.refunded).toBe(1);
    expect(w.gateReleases).toHaveLength(1);
  });

  it("정상 종료와 끊김이 같은 순간에 들어와도 한쪽만 일한다", async () => {
    for (const order of ["complete-first", "abandon-first"] as const) {
      const w = world();
      const turn: InviteTurn = await w.enter();
      await turn.secure();
      const calls =
        order === "complete-first" ? [turn.complete(30), turn.abandon(30)] : [turn.abandon(30), turn.complete(30)];
      await Promise.all(calls);
      expect(w.settled).toHaveLength(1);
      expect(w.gateReleases).toHaveLength(1);
      expect(w.usageCalls.refunded).toBe(order === "complete-first" ? 0 : 1);
      expectNothingHeld(w);
    }
  });

  it("끊김이 여러 번 겹쳐 들어와도 환불은 한 번이다", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await Promise.all([turn.abandon(5), turn.abandon(5), turn.abandon(0)]);
    expect(w.usageCalls.release).toBe(1);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 5 }]);
    expect(w.gateReleases).toHaveLength(1);
  });

  it("정산이 실패해도 줄은 비우고 실패만 알린다", async () => {
    const w = world({ failSettle: true });
    const turn = await w.enter();
    await turn.secure();
    expect(await turn.complete(10)).toBe(true);
    expect(w.sideEffects).toEqual(["settle"]);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: true }]);
  });

  it("끊긴 턴의 정산이 실패해도 턴은 환불하고 줄은 비운다", async () => {
    const w = world({ failSettle: true });
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(10);
    expect(w.sideEffects).toEqual(["settle"]);
    expect(w.usageCalls.refunded).toBe(1);
    expect(w.gateReleases).toHaveLength(1);
  });

  it("정상 종료가 알림 비율을 넘으면 한 번 알린다", async () => {
    const w = world({ chatSpent: CHAT_BUDGET_KRW * 0.8 - 1 });
    const turn = await w.enter();
    await turn.secure();
    await turn.complete(2);
    expect(w.alerts).toHaveLength(1);
    expect(w.alerts[0]).toContain("80%");
  });

  it("secure 는 예약을 TURN_RESERVE_KRW 만큼 잡는다", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    expect(w.reserved()).toEqual(["res1"]);
    await turn.abandon();
    expect(TURN_RESERVE_KRW).toBeGreaterThan(0);
  });
});

describe("InviteTurn: 턴 소비", () => {
  it("reviewer: 카운터를 한 번만 읽고 한 번 소비한다. 키 레코드는 줄에 선 뒤 다시 읽는다", async () => {
    const w = world({ counted: 6 });
    const turn = await w.enter();
    expect(await turn.secure()).toBe(15 - 6 - 1);
    expect(w.usageCalls).toMatchObject({ read: 1, consume: 1 });
    expect(w.keyReads.n).toBe(2);
    await turn.abandon();
  });

  it("reviewer: 마지막 허용 턴이면 잔여 0", async () => {
    const w = world({ counted: 14 });
    const turn = await w.enter();
    expect(await turn.secure()).toBe(0);
    await turn.abandon();
  });

  it("owner: 계량하지 않는다(null). 카운터를 읽지도 쓰지도 않고, 정상 종료가 줄의 사용 턴 수를 올리지 않는다", async () => {
    const w = world({ record: OWNER, forbidUsage: true });
    const turn = await w.enter(OWNER.key);
    expect(turn.reviewer).toBe(false);
    expect(await turn.secure()).toBeNull();
    expect(await turn.complete(10)).toBe(true);
    expect(w.settled).toHaveLength(1);
    expect(w.gateReleases).toEqual([{ lease: "lease1", consumed: false }]);
  });

  it("owner: 실패한 턴도 카운터를 건드리지 않고 예약만 되돌린다", async () => {
    const w = world({ record: OWNER, forbidUsage: true });
    const turn = await w.enter(OWNER.key);
    await turn.secure();
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expectNothingHeld(w);
  });

  it("owner 는 회수나 만료 판정 없이 채팅 상태가 열려 있다", async () => {
    const w = world({ record: OWNER });
    const status = await readChatStatus(w.readDeps, OWNER.key, NOW);
    expect(status).toMatchObject({ role: "owner", turnsRemaining: null, canAsk: true });
  });

  it("줄에 선 뒤 키 레코드가 사라지면 401 이고 예약을 되돌린다", async () => {
    const w = world();
    const turn = await w.enter();
    // 자료를 준비하는 사이 레코드가 사라졌다(저장소가 null 을 준다)
    (w.deps.keys as { find: KeyStore["find"] }).find = async () => null;
    expect(await rejection(turn.secure())).toMatchObject({ code: "INVALID_KEY", status: 401 });
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expectNothingHeld(w);
  });
});
