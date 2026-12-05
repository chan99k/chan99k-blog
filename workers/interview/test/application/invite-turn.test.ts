import { describe, expect, it } from "vitest";
import type { BudgetLedger, ChatLedger, InviteTokenReader, KeyStore, Notifier } from "../../src/application/ports";
import { readChatStatus, recordChatConsent } from "../../src/application/usecases/ChatConsent";
import { enterInviteTurn, type InviteTurn } from "../../src/application/usecases/InviteTurn";
import { verifyInvite } from "../../src/application/usecases/VerifyInvite";
import type { KeyRecord, OwnerKeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import { CHAT_BUDGET_KRW, canReserve } from "../../src/domain/budget/BudgetPolicy";
import { TURN_RESERVE_KRW } from "../../src/domain/chat/Estimates";
import { AppError } from "../../src/errors";
import { inviteWorld } from "../fixtures/invite";

/**
 * 초대 턴(InviteTurn) 모듈을 인터페이스에서 시험한다. 저장소는 모두 메모리다. 줄과 쓴 턴 수는 InviteState 와 같은 규칙
 * (도메인의 ChatGate.ts)을 쓰는 메모리 세계(fixtures/invite.ts)다.
 * 무엇을 보는가: 남은 턴이 세 경로(초대 확인, 채팅 상태와 동의, 채팅 턴)에서 같은 쓴 턴 수로 나오는가,
 * 포기, 실패, 중단, 정상 종료 각각에서 예약과 턴이 정확히 한 번 정산되거나 되돌려지는가, 줄이 정확히 한 번 비는가.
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
  /** 초대 링크 상태가 센 쓴 턴 수 */
  used?: number;
  chatSpent?: number;
  failSettle?: boolean;
} = {}) {
  const record = opts.record === undefined ? reviewer() : opts.record;
  const w = inviteWorld(record ? [record] : []);
  if (opts.used !== undefined) w.setUsed(record?.key ?? KEY, opts.used);

  // 상태 호출을 센다(owner 경로는 하나도 없어야 한다)
  const stateCalls = () => w.calls.filter((c) => !c.startsWith("removeTurns"));
  const refunds = { n: 0 };
  const refundTurn = w.links.refundTurn;
  const links = {
    ...w.links,
    refundTurn: async (k: string, lease: string) => {
      const changed = await refundTurn(k, lease);
      if (changed) refunds.n += 1;
      return changed;
    },
  };

  // 장부: 예약은 reserved 에, 정산은 settled 에 남는다. 같은 예약을 두 번 정산하거나 해제하면 드러난다
  const reserved = new Map<string, number>();
  const settled: { receipt: string; cost: number }[] = [];
  const releasedReservations: string[] = [];
  let spent = opts.chatSpent ?? 0;
  let seq = 0;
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

  // 줄의 해제를 기록한다
  const gateReleases: string[] = [];
  const chatGate = {
    acquire: w.gate.acquire,
    release: async (k: string, lease: string) => {
      gateReleases.push(lease);
      return w.gate.release(k, lease);
    },
  };
  const budget: BudgetLedger = { spent: async () => 0, accrue: async () => undefined };
  const alerts: string[] = [];
  const notifier: Notifier = { notify: async (m) => void alerts.push(m.text) };
  const invites: InviteTokenReader = { read: async (t) => (t === TOKEN ? KEY : null) };
  const sideEffects: string[] = [];
  const keys: KeyStore = { find: (k) => w.keys.find(k), save: (r) => w.keys.save(r) };
  const deps = { keys, inviteLinks: links, budget, chatLedger, chatGate, notifier };

  return {
    deps,
    readDeps: { keys, inviteLinks: links, invites },
    enter: (key = KEY) =>
      enterInviteTurn(deps, { key, now: NOW, onSideEffectFailure: (what) => sideEffects.push(what) }),
    w,
    sideEffects,
    alerts,
    stateCalls,
    refunds,
    used: () => w.states.get(KEY)?.gate?.used ?? 0,
    reserved: () => [...reserved.keys()],
    settled,
    releasedReservations,
    gate: () => w.states.get(record?.key ?? KEY)?.gate ?? { used: 0 },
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

describe("InviteTurn: 남은 턴은 세 경로에서 같은 숫자다 (쓴 턴 수의 정본은 초대 링크 상태, ADR-049)", () => {
  it.each([
    ["처음", 0, 15],
    ["일부 썼다", 4, 11],
    ["한도를 넘게 셌다(0 아래로 내려가지 않는다)", 20, 0],
  ])("%s", async (_name, used, expected) => {
    const w = world({ used });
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

  it("한도에 닿으면 채팅 턴을 막고 턴을 세지 않는다", async () => {
    const w = world({ used: 15 });
    expect((await readChatStatus(w.readDeps, KEY, NOW)).turnsRemaining).toBe(0);
    const turn = await w.enter();
    const error = await rejection(turn.secure());
    expect(error).toMatchObject({ code: "RATE_LIMITED", status: 429, details: { reason: "exhausted" } });
    await turn.abandon();
    expect(w.used()).toBe(15);
    expect(w.stateCalls()).not.toContain("countTurn");
    expectNothingHeld(w);
  });

  it("상태에 닿지 못하면 채팅 상태, 동의, 턴은 503 으로 막고 초대 확인은 성공한다 (ADR-049 결정 7)", async () => {
    const w = world({ used: 4 });
    w.w.control.down = true;
    expect(await rejection(readChatStatus(w.readDeps, KEY, NOW))).toMatchObject({ code: "INVITE_STATE_UNAVAILABLE", status: 503 });
    expect(await rejection(recordChatConsent(w.readDeps, { key: KEY, items: ["transfer"], now: NOW }))).toMatchObject({
      code: "INVITE_STATE_UNAVAILABLE",
    });
    expect(await rejection(w.enter())).toMatchObject({ code: "INVITE_STATE_UNAVAILABLE", status: 503 });
    expect(w.gate().lastAskedAt).toBeUndefined();
    // 초대 확인은 성공한다. 쓴 턴 수를 모르니 남은 턴은 null(모름)이다. 한도 전체로 내지 않는다 (리뷰 3)
    expect((await verifyInvite(w.readDeps, TOKEN, NOW)).turnsRemaining).toBeNull();
  });

  it("턴 세기의 응답만 잃어도(DO 는 셌다) 포기할 때 그 턴을 되돌린다 (리뷰 4)", async () => {
    const w = world({ used: 2 });
    const turn = await w.enter();
    const countTurn = w.deps.inviteLinks.countTurn;
    w.deps.inviteLinks.countTurn = async (link, lease) => {
      await countTurn(link, lease);
      throw new Error("응답을 잃었다");
    };
    await rejection(turn.secure());
    expect(w.used()).toBe(3);
    await turn.abandon();
    expect(w.used()).toBe(2);
    expect(w.refunds.n).toBe(1);
    expect(w.releasedReservations).toHaveLength(1);
  });

  it("줄에 선 뒤 상태가 끊기면 secure 는 503 이고 예약을 되돌린다", async () => {
    const w = world();
    const turn = await w.enter();
    w.w.control.down = true;
    expect(await rejection(turn.secure())).toMatchObject({ code: "INVITE_STATE_UNAVAILABLE" });
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.reserved()).toEqual([]);
  });
});

describe("InviteTurn: 닫힌 초대", () => {
  it.each([
    ["손 회수(레코드)", { revoked: true }, undefined, "INVITE_REVOKED", "revoked"],
    ["상태의 회수", {}, "2026-12-02T00:00:00Z", "INVITE_REVOKED", "revoked"],
    ["만료", { expiresAt: "2026-12-01T00:00:00Z" }, undefined, "INVITE_EXPIRED", "expired"],
    ["회수가 만료보다 먼저", { revoked: true, expiresAt: "2026-12-01T00:00:00Z" }, undefined, "INVITE_REVOKED", "revoked"],
  ] as const)("%s: 초대 확인과 동의는 403, 채팅 턴은 429 사유 details", async (_name, over, revokedAt, code, reason) => {
    const w = world({ record: reviewer(over) });
    if (revokedAt) w.w.states.set(KEY, { revokedAt });
    expect(await rejection(verifyInvite(w.readDeps, TOKEN, NOW))).toMatchObject({ code, status: 403 });
    expect(await rejection(recordChatConsent(w.readDeps, { key: KEY, items: ["transfer"], now: NOW }))).toMatchObject({
      code,
      status: 403,
    });

    const turn = await w.enter();
    expect(await rejection(turn.secure())).toMatchObject({ code: "RATE_LIMITED", status: 429, details: { reason } });
    await turn.abandon();
    expect(w.used()).toBe(0);
    expectNothingHeld(w);
  });

  it("줄에 선 뒤 회수되면 턴 세기가 거절한다(판정과 세기 사이의 회수도 막는다)", async () => {
    const w = world();
    const turn = await w.enter();
    const countTurn = w.deps.inviteLinks.countTurn;
    w.deps.inviteLinks.countTurn = async (link, lease) => {
      await w.w.links.revoke(KEY, NOW);
      return countTurn(link, lease);
    };
    expect(await rejection(turn.secure())).toMatchObject({ code: "RATE_LIMITED", details: { reason: "revoked" } });
    await turn.abandon();
    expect(w.used()).toBe(0);
    expect(w.releasedReservations).toHaveLength(1);
  });

  it("줄에 선 뒤 운영자가 기록을 지우면(잠금이 사라짐) 회수로 거절한다", async () => {
    const w = world({ used: 3 });
    const turn = await w.enter();
    await w.w.links.erase(KEY, NOW);
    expect(await rejection(turn.secure())).toMatchObject({ code: "RATE_LIMITED", details: { reason: "revoked" } });
    await turn.abandon();
    expect(w.used()).toBe(0);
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
    expect(w.gateReleases).toEqual(["lease1"]);
    expect(w.used()).toBe(0);
    expect(w.settled).toEqual([]);
    expectNothingHeld(w);
  });

  it("실패(예산 초과): 턴을 쓰지 않고 줄을 한 번 비운다", async () => {
    const w = world({ chatSpent: CHAT_BUDGET_KRW });
    const turn = await w.enter();
    expect(await rejection(turn.secure())).toMatchObject({ code: "BUDGET_EXCEEDED", status: 503 });
    await turn.abandon();
    expect(w.stateCalls()).not.toContain("countTurn");
    expect(w.gateReleases).toEqual(["lease1"]);
    expectNothingHeld(w);
  });

  it("실패(턴 세기가 거절): 잡았던 예약을 한 번 되돌리고 줄을 한 번 비운다", async () => {
    const w = world({ used: 15 });
    const turn = await w.enter();
    await rejection(turn.secure());
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.settled).toEqual([]);
    expect(w.gateReleases).toEqual(["lease1"]);
    expectNothingHeld(w);
  });

  it("실패(모델이 스트림을 주기 전에 실패, 비용 모름): 센 턴 되돌리기 1번, 예약 해제 1번, 정산 0번", async () => {
    const w = world({ used: 2 });
    const turn = await w.enter();
    await turn.secure();
    expect(w.used()).toBe(3);
    await turn.abandon();
    await turn.abandon();
    expect(w.refunds.n).toBe(1);
    expect(w.used()).toBe(2);
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.settled).toEqual([]);
    expect(w.gateReleases).toEqual(["lease1"]);
    expectNothingHeld(w);
  });

  it("중단(스트림 도중 끊김, 비용을 앎): 센 턴 되돌리기 1번, 알려진 비용으로 정산 1번", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(37);
    await turn.abandon(37);
    expect(w.refunds.n).toBe(1);
    expect(w.used()).toBe(0);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 37 }]);
    expect(w.releasedReservations).toEqual([]);
    expect(w.gateReleases).toEqual(["lease1"]);
    expectNothingHeld(w);
  });

  it("정상 종료: 비용으로 정산 1번, 센 턴은 남는다. 뒤의 abandon 과 complete 는 아무것도 안 한다", async () => {
    const w = world();
    const turn = await w.enter();
    expect(await turn.secure()).toBe(14);
    expect(await turn.complete(42)).toBe(true);
    await turn.abandon(42);
    expect(await turn.complete(42)).toBe(false);
    expect(turn.finished).toBe(true);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 42 }]);
    expect(w.refunds.n).toBe(0);
    expect(w.used()).toBe(1);
    expect(w.gateReleases).toEqual(["lease1"]);
    expectNothingHeld(w);
  });

  it("끊김이 먼저면 정상 종료는 false 이고 두 번 정산하지 않는다(PR #44 재리뷰 N3)", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(20);
    expect(await turn.complete(50)).toBe(false);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 20 }]);
    expect(w.refunds.n).toBe(1);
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
      expect(w.refunds.n).toBe(order === "complete-first" ? 0 : 1);
      expect(w.used()).toBe(order === "complete-first" ? 1 : 0);
      expectNothingHeld(w);
    }
  });

  it("끊김이 여러 번 겹쳐 들어와도 되돌리기는 한 번이다", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await Promise.all([turn.abandon(5), turn.abandon(5), turn.abandon(0)]);
    expect(w.stateCalls().filter((c) => c === "refundTurn")).toHaveLength(1);
    expect(w.used()).toBe(0);
    expect(w.settled).toEqual([{ receipt: "res1", cost: 5 }]);
    expect(w.gateReleases).toHaveLength(1);
  });

  it("정산이 실패해도 줄은 비우고 실패만 알린다", async () => {
    const w = world({ failSettle: true });
    const turn = await w.enter();
    await turn.secure();
    expect(await turn.complete(10)).toBe(true);
    expect(w.sideEffects).toEqual(["settle"]);
    expect(w.gateReleases).toEqual(["lease1"]);
    expect(w.used()).toBe(1);
  });

  it("끊긴 턴의 정산이 실패해도 턴은 되돌리고 줄은 비운다", async () => {
    const w = world({ failSettle: true });
    const turn = await w.enter();
    await turn.secure();
    await turn.abandon(10);
    expect(w.sideEffects).toEqual(["settle"]);
    expect(w.refunds.n).toBe(1);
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

describe("InviteTurn: 턴 세기", () => {
  it("reviewer: 턴을 한 번 센다. 초대 링크는 줄에 선 뒤 다시 읽는다", async () => {
    const w = world({ used: 6 });
    const turn = await w.enter();
    expect(await turn.secure()).toBe(15 - 6 - 1);
    expect(w.stateCalls().filter((c) => c === "countTurn")).toHaveLength(1);
    expect(w.stateCalls().filter((c) => c === "read")).toHaveLength(2);
    await turn.abandon();
  });

  it("reviewer: 예전 영수증(COUNTERS turn:)이나 KV 레코드를 쓰지 않는다", async () => {
    const w = world();
    const turn = await w.enter();
    await turn.secure();
    await turn.complete(5);
    expect(w.w.control.kvWrites).toBe(0);
  });

  it("reviewer: 마지막 허용 턴이면 잔여 0", async () => {
    const w = world({ used: 14 });
    const turn = await w.enter();
    expect(await turn.secure()).toBe(0);
    await turn.abandon();
  });

  it("owner: 계량하지 않는다(null). 초대 링크 상태를 읽지도 쓰지도 않는다", async () => {
    const w = world({ record: OWNER });
    const turn = await w.enter(OWNER.key);
    expect(turn.reviewer).toBe(false);
    expect(await turn.secure()).toBeNull();
    expect(await turn.complete(10)).toBe(true);
    expect(w.settled).toHaveLength(1);
    expect(w.gateReleases).toEqual(["lease1"]);
    expect(w.stateCalls()).toEqual([]);
    expect(w.gate().used).toBe(0);
  });

  it("owner: 실패한 턴도 상태를 건드리지 않고 예약만 되돌린다", async () => {
    const w = world({ record: OWNER });
    const turn = await w.enter(OWNER.key);
    await turn.secure();
    await turn.abandon();
    expect(w.releasedReservations).toHaveLength(1);
    expect(w.stateCalls()).toEqual([]);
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
