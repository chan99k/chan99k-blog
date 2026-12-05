import { DurableObject } from "cloudflare:workers";
import type {
  ChatGate,
  ChatGateAdmin,
  ChatGateTally,
  ChatLedger,
  ChatSpendReader,
  InviteClosure,
  InviteClosureKind,
} from "../../application/ports";
import { budgetMonthOf, canReserve } from "../../domain/budget/BudgetPolicy";
import { acquired, gateRefusal, gateRetainUntilMs, holdsLease, released, type GateState } from "../../domain/chat/ChatGate";
import { RETENTION_DAYS } from "../../domain/chat/Retention";

/**
 * 채팅의 동시성 대책(PR #44 리뷰 H1, 2026-12-04 소유자 결정 A안). Durable Object 두 종류다.
 *
 * - ChatKeyGate: 초대 링크(keyId)마다 하나. 처리 중인 턴 하나, 5초 간격, 사용 턴 수를 한곳에서 판정한다
 * - ChatBudget: 전역에 하나. 채팅 몫의 월 지출(정산한 금액과 잡아 둔 금액)을 한곳에서 센다
 *
 * DO 의 메서드는 저장소를 읽고 판정하고 쓰는 사이에 바깥 I/O 가 없다. DO 의 입력 게이트가 그사이 다른 요청의
 * 끼어듦을 막으므로 "확인하고 쓰기"가 원자적이다. 판정 규칙은 도메인(ChatGate.ts, BudgetPolicy.ts)에 있고 여기는 저장만 한다.
 *
 * 벤더 종속(ADR-028): 동시성을 DO 에 맡기면 Cloudflare 를 떠날 때 같은 일을 하는 잠금(DB 행 잠금 등)이 필요해진다.
 * 상태는 작고(초대 링크마다 숫자 몇 개, 달마다 합계 하나) 포트(ChatGate, ChatLedger) 뒤에 있어 어댑터만 바꾸면 된다.
 */
export class ChatKeyGate extends DurableObject {
  async acquire(nowMs: number): Promise<{ ok: true; lease: string; used: number } | { ok: false; reason: "busy" | "too_soon" }> {
    const state = (await this.ctx.storage.get<GateState>("gate")) ?? { used: 0 };
    const refusal = gateRefusal(state, nowMs);
    if (refusal) return { ok: false, reason: refusal };
    const lease = crypto.randomUUID();
    await this.ctx.storage.put("gate", acquired(state, lease, nowMs));
    // 마지막 질문 + 90일에 줄의 상태(사용 턴 수, 시각)를 지운다. 받아들일 때마다 미룬다(PR #44 재리뷰 N5)
    await this.ctx.storage.setAlarm(gateRetainUntilMs(nowMs, RETENTION_DAYS));
    return { ok: true, lease, used: state.used };
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  /** 이 잠금을 쥐고 있었으면 풀고 true. 상태가 지워졌거나(reset) 다른 잠금이면 아무것도 하지 않고 false */
  async release(lease: string, consumed: boolean): Promise<boolean> {
    const state = await this.ctx.storage.get<GateState>("gate");
    if (!state || !holdsLease(state, lease)) return false;
    await this.ctx.storage.put("gate", released(state, lease, consumed));
    return true;
  }

  /** 줄이 센 사용 턴 수(운영 화면, C9K-434). 읽기만 하고 상태를 만들지 않는다 */
  async used(): Promise<number> {
    return (await this.ctx.storage.get<GateState>("gate"))?.used ?? 0;
  }

  /**
   * 상태와 지우기 알람을 모두 지운다(운영자의 기록 지우기, C9K-434). 처리 중인 턴이 있으면 그 턴의 release 는
   * 상태가 없어 아무 일도 하지 않고 false 를 돌려준다(위 release). 그 턴은 턴 기록을 쓰지 않는다(InviteTurn, C9K-471).
   * 링크는 지우기 전에 회수되므로 다음 질문은 턴 소비에서 거절된다
   */
  async reset(): Promise<void> {
    // 운영자가 닫았다는 표시(close)는 남긴다. 지우기는 표시를 남긴 뒤에 오고, 표시는 그 뒤에 들어온 쓰기를 위해 있다
    const closed = await this.ctx.storage.get<ClosureMark>("closed");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (closed) {
      await this.ctx.storage.put("closed", closed);
      await this.ctx.storage.setAlarm(closed.at + RETENTION_DAYS * 86_400_000);
    }
  }

  /**
   * 운영자가 이 초대를 닫았다는 표시를 남긴다(C9K-471, KV 되살아남 M2). removed 는 revoked 를 덮고, 거꾸로는 덮지 않는다.
   * 남긴 때부터 90일 뒤에 지운다(알람이 그보다 늦으면 늦은 쪽을 그대로 둔다)
   */
  async close(kind: InviteClosureKind): Promise<void> {
    const now = Date.now();
    const current = await this.ctx.storage.get<ClosureMark>("closed");
    const next: ClosureMark = current?.kind === "removed" ? current : { kind, at: now };
    await this.ctx.storage.put("closed", next);
    const until = now + RETENTION_DAYS * 86_400_000;
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm < until) await this.ctx.storage.setAlarm(until);
  }

  /** 남은 표시. 읽기만 한다 */
  async closure(): Promise<InviteClosureKind | null> {
    return (await this.ctx.storage.get<ClosureMark>("closed"))?.kind ?? null;
  }
}

interface ClosureMark {
  kind: InviteClosureKind;
  /** 남긴 시각(epoch ms) */
  at: number;
}

interface MonthLedger {
  /** 정산한 금액의 합(원) */
  committed: number;
  /** 잡아 둔 금액. 영수증 id -> 금액과 잡은 시각(epoch ms) */
  held: Record<string, { cost: number; at: number }>;
}

/**
 * 잡아 둔 금액의 수명. 워커가 턴 도중에 죽어 정산도 환불도 못 하면 이 시간이 지난 선점은 지출에서 뺀다.
 * 잠금 수명(GATE_LEASE_MS, 2분)보다 길게 잡아, 살아 있는 턴의 선점이 먼저 사라지지 않게 한다
 */
const HOLD_TTL_MS = 10 * 60_000;

const round2 = (x: number) => Math.round(x * 100) / 100;

export class ChatBudget extends DurableObject {
  private async month(key: string, nowMs: number): Promise<MonthLedger> {
    const ledger = (await this.ctx.storage.get<MonthLedger>(key)) ?? { committed: 0, held: {} };
    for (const [id, h] of Object.entries(ledger.held)) if (nowMs - h.at > HOLD_TTL_MS) delete ledger.held[id];
    return ledger;
  }

  private static spentOf(ledger: MonthLedger, except?: string): number {
    const held = Object.entries(ledger.held).reduce((n, [id, h]) => (id === except ? n : n + h.cost), 0);
    return round2(ledger.committed + held);
  }

  async tryReserve(monthKey: string, cost: number, ceiling: number, nowMs: number): Promise<string | null> {
    const ledger = await this.month(monthKey, nowMs);
    if (!canReserve(ChatBudget.spentOf(ledger), cost, ceiling)) return null;
    const id = crypto.randomUUID();
    ledger.held[id] = { cost, at: nowMs };
    await this.ctx.storage.put(monthKey, ledger);
    return id;
  }

  async settle(monthKey: string, id: string, cost: number, nowMs: number): Promise<{ beforeKrw: number; afterKrw: number }> {
    const ledger = await this.month(monthKey, nowMs);
    const beforeKrw = ChatBudget.spentOf(ledger, id);
    delete ledger.held[id];
    ledger.committed = round2(ledger.committed + Math.max(0, cost));
    await this.ctx.storage.put(monthKey, ledger);
    return { beforeKrw, afterKrw: round2(beforeKrw + Math.max(0, cost)) };
  }

  async release(monthKey: string, id: string, nowMs: number): Promise<void> {
    const ledger = await this.month(monthKey, nowMs);
    if (!(id in ledger.held)) return;
    delete ledger.held[id];
    await this.ctx.storage.put(monthKey, ledger);
  }

  async spent(monthKey: string, nowMs: number): Promise<number> {
    return ChatBudget.spentOf(await this.month(monthKey, nowMs));
  }
}

/** 장부 DO 의 이름. 하나만 쓴다(전역 합계라 쪼개면 원자성이 깨진다) */
const BUDGET_NAME = "chat-budget";

/** 장부의 달. 한국 시간(KST) 달이다(BudgetPolicy.budgetMonthOf, C9K-471) */
const monthOf = budgetMonthOf;

/** 초대 링크마다의 줄. DO 이름이 곧 keyId 다 */
export function durableChatGate(namespace: DurableObjectNamespace<ChatKeyGate>): ChatGate {
  const stub = (keyId: string) => namespace.get(namespace.idFromName(keyId));
  return {
    acquire: (keyId, now) => stub(keyId).acquire(now.getTime()),
    release: (keyId, lease, consumed) => stub(keyId).release(lease, consumed),
  };
}

/**
 * 채팅 몫 장부. 영수증은 `<YYYY-MM>:<id>` 라서 달이 바뀐 뒤의 정산과 환불도 잡은 달의 장부로 간다.
 * 달마다의 합계는 기한 없이 남는다(초대 링크 이름 없음). ADR-045 결정 4 의 "월 단위 합계는 계속 보관"이 이것이다
 */
export function durableChatLedger(namespace: DurableObjectNamespace<ChatBudget>): ChatLedger {
  const stub = () => namespace.get(namespace.idFromName(BUDGET_NAME));
  const split = (receipt: string) => {
    const i = receipt.indexOf(":");
    return { month: receipt.slice(0, i), id: receipt.slice(i + 1) };
  };
  return {
    tryReserve: async (cost, now, ceiling) => {
      const month = monthOf(now);
      const id = await stub().tryReserve(month, cost, ceiling, now.getTime());
      return id ? `${month}:${id}` : null;
    },
    settle: (receipt, cost) => {
      const { month, id } = split(receipt);
      return stub().settle(month, id, cost, Date.now());
    },
    release: (receipt) => {
      const { month, id } = split(receipt);
      return stub().release(month, id, Date.now());
    },
  };
}

/** 줄이 센 사용 턴 수만 읽는다. 남은 턴의 하한(InviteTurn). 운영 화면의 것과 같은 바인딩이다 */
export function durableChatGateTally(namespace: DurableObjectNamespace<ChatKeyGate>): ChatGateTally {
  return { used: (keyId) => namespace.get(namespace.idFromName(keyId)).used() };
}

/** 운영 화면이 줄을 읽고 지운다. 채팅 플래그(CHAT_ENABLED)와 상관없이 바인딩만 있으면 만든다(container.ts) */
export function durableChatGateAdmin(namespace: DurableObjectNamespace<ChatKeyGate>): ChatGateAdmin {
  const stub = (keyId: string) => namespace.get(namespace.idFromName(keyId));
  return {
    used: (keyId) => stub(keyId).used(),
    reset: (keyId) => stub(keyId).reset(),
  };
}

/** 이번 달 채팅 몫 지출. 장부는 한국 시간 달(monthOf)로 나눈다 */
export function durableChatSpend(namespace: DurableObjectNamespace<ChatBudget>): ChatSpendReader {
  return {
    spent: (now) => namespace.get(namespace.idFromName(BUDGET_NAME)).spent(monthOf(now), now.getTime()),
  };
}

/** 운영자가 초대를 닫았다는 표시(C9K-471). 줄과 같은 DO(초대 링크마다 하나)에 둔다. 채팅 플래그와 상관없이 바인딩만 있으면 만든다 */
export function durableInviteClosure(namespace: DurableObjectNamespace<ChatKeyGate>): InviteClosure {
  const stub = (keyId: string) => namespace.get(namespace.idFromName(keyId));
  return {
    read: (keyId) => stub(keyId).closure(),
    mark: (keyId, kind) => stub(keyId).close(kind),
  };
}
