import { DurableObject } from "cloudflare:workers";
import type { ChatGate, ChatLedger, ChatSpendReader, InviteStateStore, TurnCount } from "../../application/ports";
import { budgetMonthOf, canReserve } from "../../domain/budget/BudgetPolicy";
import {
  acquired,
  counted,
  gateRefusal,
  gateRetainUntilMs,
  holdsLease,
  refunded,
  released,
  type GateState,
} from "../../domain/chat/ChatGate";
import { withConsent, type ChatConsent, type ConsentItem } from "../../domain/chat/Consent";
import { RETENTION_DAYS } from "../../domain/chat/Retention";

/**
 * 채팅의 동시성 대책(PR #44 리뷰 H1, 2026-12-04 소유자 결정 A안)과 초대 링크의 바뀌는 상태(ADR-049). Durable Object 두 종류다.
 *
 * - InviteState: 초대 링크(keyId)마다 하나. 줄(처리 중인 턴 하나, 5초 간격)과 쓴 턴 수에 더해 방문 시각, 동의 시각, 회수를
 *   필드로 따로 갖는다. KV 초대 레코드는 발급 뒤 다시 쓰지 않고, 바뀌는 상태는 여기에만 쓴다. 예전 이름은 ChatKeyGate 다
 *   (wrangler 마이그레이션 v3 의 renamed_classes 가 저장된 객체를 그대로 옮긴다)
 * - ChatBudget: 전역에 하나. 채팅 몫의 월 지출(정산한 금액과 잡아 둔 금액)을 한곳에서 센다
 *
 * DO 의 메서드는 저장소를 읽고 판정하고 쓰는 사이에 바깥 I/O 가 없다. DO 의 입력 게이트가 그사이 다른 요청의
 * 끼어듦을 막으므로 "확인하고 쓰기"가 원자적이다. 판정 규칙은 도메인(ChatGate.ts, BudgetPolicy.ts, Consent.ts)에 있고 여기는 저장만 한다.
 *
 * 벤더 종속(ADR-028): 동시성을 DO 에 맡기면 Cloudflare 를 떠날 때 같은 일을 하는 잠금(DB 행 잠금 등)이 필요해진다.
 * 상태는 작고(초대 링크마다 숫자와 시각 몇 개, 달마다 합계 하나) 포트(ChatGate, InviteStateStore, ChatLedger) 뒤에 있어 어댑터만 바꾸면 된다.
 */

/**
 * InviteState 의 저장 키. 필드마다 키를 따로 둬서 한 필드의 쓰기가 다른 필드를 덮지 않는다(C9K-490 의 덮어쓰기 유실을 구조로 막는다).
 * GATE 는 ChatKeyGate 때의 키와 값 모양 그대로다(배포 뒤 이미 있는 DO 의 used, lease 를 그대로 읽는다)
 */
const KEY = {
  gate: "gate",
  visit: "visit",
  consent: "consent",
  revoked: "revoked",
  expiresAt: "expiresAt",
  /**
   * C9K-471 의 닫힘 표시({ kind, at }). C9K-501 에서 걷어 내 새로 쓰지 않는다. 그 전에 남은 표시는 운영자가 회수했다는
   * 뜻이므로 처음 닿는 때 회수(revoked, 시각은 표시를 남긴 때)로 옮기고 지운다(migrateLegacyClosure). 처리방침에 없는 항목이 남지 않게 한다
   */
  legacyClosed: "closed",
  /**
   * "초대 레코드까지 지우기"가 상태를 지우는 시각(epoch ms). 이 키가 있으면 회수만 남은 채 방문, 동의, 줄 쓰기를 받지 않고,
   * 알람이 이 시각에 모두 지운다(retain 이 이 시각을 넘겨 미루지 않는다)
   */
  eraseAt: "eraseAt",
} as const;

const DAY_MS = 86_400_000;

/**
 * "초대 레코드까지 지우기" 뒤 회수를 남겨 두는 시간. KV 는 지운 레코드가 다른 곳에서 최대 60초쯤 더 보일 수 있다. 그동안 예전 쿠키로
 * 들어온 동의나 질문이 회수 없는 빈 상태(쓴 턴 0)를 보지 않도록, 회수만 남긴 채 이 시간 뒤에 알람이 모두 지운다
 */
export const ERASE_DELAY_MS = 5 * 60_000;

interface VisitState {
  /** epoch ms */
  firstSeenAt: number;
  lastSeenAt: number;
}

interface LegacyClosure {
  kind: "revoked" | "removed";
  /** 남긴 시각(epoch ms) */
  at: number;
}

/** 초대 링크 상태를 한 번에 읽은 값. 시각은 epoch ms 다 */
export interface InviteStateRecord {
  used: number;
  firstSeenAt?: number;
  lastSeenAt?: number;
  consent?: ChatConsent;
  revokedAt?: number;
  expiresAt?: number;
}

export class InviteState extends DurableObject {
  async acquire(nowMs: number): Promise<{ ok: true; lease: string; used: number } | { ok: false; reason: "busy" | "too_soon" }> {
    const state = (await this.ctx.storage.get<GateState>(KEY.gate)) ?? { used: 0 };
    const refusal = gateRefusal(state, nowMs);
    if (refusal) return { ok: false, reason: refusal };
    const lease = crypto.randomUUID();
    await this.ctx.storage.put(KEY.gate, acquired(state, lease, nowMs));
    // 만료를 모르는 줄(owner, 만료를 아직 적지 않은 초대)은 마지막 질문 + 90일에 지운다. 받아들일 때마다 미룬다(PR #44 재리뷰 N5).
    // 지우는 중(eraseAt)이면 알람은 그 시각 그대로라 여기서 생긴 줄도 함께 지워지고, 턴 세기는 회수로 거절된다
    await this.retain();
    return { ok: true, lease, used: state.used };
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  /**
   * 이 잠금을 쥐고 있었으면 풀고 true. 줄이 지워졌거나(reset) 다른 잠금이면 아무것도 하지 않고 false.
   * 쓴 턴 수는 바꾸지 않는다(턴은 countTurn 에서 센다). 두 번째 인자는 C9K-501 이전 워커가 넘기던 값이고 읽지 않는다
   */
  async release(lease: string): Promise<boolean> {
    const state = await this.ctx.storage.get<GateState>(KEY.gate);
    if (!state || !holdsLease(state, lease)) return false;
    await this.ctx.storage.put(KEY.gate, released(state, lease));
    return true;
  }

  /**
   * 턴 하나를 센다(ADR-049 결정 3, C9K-501). 이 잠금을 쥐고 있고, 회수되지 않았고, 쓴 턴 수가 limit 아래일 때만 하나 올린다.
   * 확인과 증가가 입력 게이트 안에서 한 번에 일어나 동시에 들어온 턴이 한도를 넘지 못한다. 손 회수(KV 레코드의 revoked)와
   * 만료는 부르는 쪽이 앞서 본다. 센 뒤의 쓴 턴 수를 돌려준다
   */
  async countTurn(lease: string, limit: number): Promise<TurnCount> {
    if (await this.erasing()) return { ok: false, reason: "revoked" };
    const state = await this.ctx.storage.get<GateState>(KEY.gate);
    if (!state) return { ok: false, reason: "lost" };
    const result = counted(state, lease, limit, (await this.revokedAtOf()) !== undefined);
    if (!result.ok) return result;
    await this.ctx.storage.put(KEY.gate, result.state);
    return { ok: true, used: result.state.used };
  }

  /**
   * 포기한 턴을 되돌린다(쓴 턴 수의 정본은 이 카운트다, ADR-049). 턴마다 한 번이다: 마지막으로 센 잠금(countedLease)과 같을 때만
   * 하나 내린다(ChatGate.refunded). 줄이 지워진 뒤(reset)에 오면 아무것도 하지 않는다. 지운 뒤에 상태를 다시 만들지 않는다.
   * 되돌렸는가를 돌려준다
   */
  async refundTurn(lease: string): Promise<boolean> {
    const state = await this.ctx.storage.get<GateState>(KEY.gate);
    if (!state) return false;
    const result = refunded(state, lease);
    if (result.changed) await this.ctx.storage.put(KEY.gate, result.state);
    return result.changed;
  }

  /**
   * 방문을 적는다. 처음 시각은 한 번만 적고 최근 시각은 매번 바꾼다. 처음 적을 때 seedFirstSeenAtMs(C9K-501 이전에 KV 레코드에
   * 남은 처음 방문 시각)가 있으면 그것을 처음 시각으로 쓴다
   */
  async recordVisit(nowMs: number, expiresAtMs: number, seedFirstSeenAtMs?: number): Promise<void> {
    // 지우는 중이면 적지 않는다(지운 링크의 방문이 다시 생기지 않게)
    if (await this.erasing()) return;
    const current = await this.ctx.storage.get<VisitState>(KEY.visit);
    const seed = seedFirstSeenAtMs !== undefined && Number.isFinite(seedFirstSeenAtMs) ? seedFirstSeenAtMs : undefined;
    const next: VisitState = { firstSeenAt: current?.firstSeenAt ?? seed ?? nowMs, lastSeenAt: nowMs };
    await this.ctx.storage.put(KEY.visit, next);
    await this.noteExpiry(expiresAtMs);
  }

  /**
   * 동의를 적는다. 이미 동의한 항목의 시각은 바꾸지 않는다(withConsent, 처음 동의한 시각이 증거다).
   * 처음 적을 때 seed(C9K-501 이전에 KV 레코드에 남은 동의)가 있으면 그 위에 얹는다. 그래야 예전에 한 항목만 동의한 초대가
   * 나머지 하나를 동의했을 때 앞의 동의를 잃지 않는다
   */
  async recordConsent(items: ConsentItem[], nowMs: number, expiresAtMs: number, seed?: ChatConsent): Promise<ChatConsent> {
    const current = (await this.ctx.storage.get<ChatConsent>(KEY.consent)) ?? seed;
    const next = withConsent(current, items, new Date(nowMs));
    // 지우는 중이면 적지 않는다. 동의만 계산해 돌려준다(부르는 쪽은 회수를 보고 이미 막았거나 곧 막는다)
    if (await this.erasing()) return next;
    await this.ctx.storage.put(KEY.consent, next);
    await this.noteExpiry(expiresAtMs);
    return next;
  }

  /** 회수한다. 처음 회수한 시각을 남긴다. 되돌리는 메서드는 없다(회수는 한 방향이다, ADR-049 결정 4) */
  async revoke(nowMs: number, expiresAtMs: number): Promise<void> {
    if ((await this.revokedAtOf()) === undefined) await this.ctx.storage.put(KEY.revoked, nowMs);
    await this.noteExpiry(expiresAtMs);
  }

  /** 상태 전부를 읽는다. 읽기만 하고 상태를 만들지 않는다 */
  async snapshot(): Promise<InviteStateRecord> {
    const got = await this.ctx.storage.get<unknown>([KEY.gate, KEY.visit, KEY.consent, KEY.expiresAt]);
    const gate = got.get(KEY.gate) as GateState | undefined;
    const visit = got.get(KEY.visit) as VisitState | undefined;
    const consent = got.get(KEY.consent) as ChatConsent | undefined;
    const expiresAt = got.get(KEY.expiresAt) as number | undefined;
    const revokedAt = await this.revokedAtOf();
    return {
      used: gate?.used ?? 0,
      ...(visit ? { firstSeenAt: visit.firstSeenAt, lastSeenAt: visit.lastSeenAt } : {}),
      ...(consent ? { consent } : {}),
      ...(revokedAt !== undefined ? { revokedAt } : {}),
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    };
  }

  /**
   * 운영자의 기록 지우기(C9K-434, ADR-049 결정 4). 줄(쓴 턴 수, 잠금, 마지막 질문 시각)만 지우고 방문 시각, 동의, 회수, 만료는 남긴다.
   * 처리 중인 턴이 있으면 그 턴의 countTurn 은 lost 로 거절되고, release 는 줄이 없어 false 를 돌려준다. 그 턴은 턴 기록을
   * 쓰지 않는다(InviteTurn, C9K-471). 링크는 지우기 전에 회수되므로 다음 질문도 거절된다.
   * 남은 상태가 없으면 지우기 알람도 지운다
   */
  async reset(): Promise<void> {
    await this.migrateLegacyClosure();
    await this.ctx.storage.delete(KEY.gate);
    await this.retain();
  }

  /**
   * "초대 레코드까지 지우기"(처리방침 6번). 방문, 동의, 줄과 쓴 턴 수, 만료를 지금 지우고, 회수만 남긴 채 ERASE_DELAY_MS 뒤에
   * 알람이 모두 지운다. 그사이 방문, 동의, 줄 쓰기는 받지 않는다. 회수가 없었으면(부르는 쪽이 먼저 회수한다) 지금 시각으로 남긴다
   */
  async erase(nowMs: number = Date.now()): Promise<void> {
    const revokedAt = (await this.revokedAtOf()) ?? nowMs;
    await this.ctx.storage.delete([KEY.gate, KEY.visit, KEY.consent, KEY.expiresAt]);
    await this.ctx.storage.put(KEY.revoked, revokedAt);
    if ((await this.ctx.storage.get<number>(KEY.eraseAt)) === undefined) {
      await this.ctx.storage.put(KEY.eraseAt, nowMs + ERASE_DELAY_MS);
    }
    await this.retain();
  }

  private async erasing(): Promise<boolean> {
    return (await this.ctx.storage.get<number>(KEY.eraseAt)) !== undefined;
  }

  /** 회수한 시각. 예전 닫힘 표시가 남았으면 먼저 회수로 옮긴다 */
  private async revokedAtOf(): Promise<number | undefined> {
    await this.migrateLegacyClosure();
    return this.ctx.storage.get<number>(KEY.revoked);
  }

  /**
   * C9K-471 의 닫힘 표시(revoked, removed 모두 운영자가 닫은 것이다)를 회수로 옮기고 표시를 지운다. 회수가 이미 있으면 표시만 지운다.
   * 상태를 새로 만들지 않는다(표시가 있을 때만 쓴다)
   */
  private async migrateLegacyClosure(): Promise<void> {
    const closure = await this.ctx.storage.get<LegacyClosure>(KEY.legacyClosed);
    if (!closure) return;
    if ((await this.ctx.storage.get<number>(KEY.revoked)) === undefined) await this.ctx.storage.put(KEY.revoked, closure.at);
    await this.ctx.storage.delete(KEY.legacyClosed);
    await this.retain();
  }

  /** 초대의 만료 시각을 적고 지우기 알람을 다시 건다. 읽을 수 없는 값은 적지 않는다 */
  private async noteExpiry(expiresAtMs: number): Promise<void> {
    if (Number.isFinite(expiresAtMs)) await this.ctx.storage.put(KEY.expiresAt, expiresAtMs);
    await this.retain();
  }

  /**
   * 지우기 알람을 남은 상태에 맞춘다. 지우는 중(eraseAt)이면 그 시각이다(미루지 않는다).
   * 아니면 만료를 알 때 만료 + 90일이다(초대 레코드와 같은 기한, ADR-045 결정 4, ADR-049 결정 5).
   * 만료를 모르는 줄은 마지막 질문 + 90일, 예전 닫힘 표시는 남긴 때 + 90일이고, 여럿이면 가장 늦은 쪽이다.
   * 만료를 아는 초대는 만료 뒤에 질문할 수 없어 줄의 기한이 만료 + 90일을 넘지 않는다.
   * 셋 다 없는데 상태가 남았으면 회수가 있으면 회수 + 90일(옮긴 닫힘 표시의 기한을 잇는다), 없으면(만료를 읽지 못한 방문, 동의) 지금 + 90일이다.
   * 남은 상태가 하나도 없으면 알람과 저장소를 비운다
   */
  private async retain(): Promise<void> {
    const got = await this.ctx.storage.get<unknown>([
      KEY.gate,
      KEY.visit,
      KEY.consent,
      KEY.revoked,
      KEY.expiresAt,
      KEY.legacyClosed,
      KEY.eraseAt,
    ]);
    if (got.size === 0) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    const eraseAt = got.get(KEY.eraseAt) as number | undefined;
    if (eraseAt !== undefined) {
      if ((await this.ctx.storage.getAlarm()) !== eraseAt) await this.ctx.storage.setAlarm(eraseAt);
      return;
    }
    const retention = RETENTION_DAYS * DAY_MS;
    const candidates: number[] = [];
    const expiresAt = got.get(KEY.expiresAt) as number | undefined;
    const lastAskedAt = (got.get(KEY.gate) as GateState | undefined)?.lastAskedAt;
    const closedAt = (got.get(KEY.legacyClosed) as LegacyClosure | undefined)?.at;
    const revokedAt = got.get(KEY.revoked) as number | undefined;
    if (expiresAt !== undefined) candidates.push(expiresAt + retention);
    if (lastAskedAt !== undefined) candidates.push(gateRetainUntilMs(lastAskedAt, RETENTION_DAYS));
    if (closedAt !== undefined) candidates.push(closedAt + retention);
    if (candidates.length === 0) candidates.push((revokedAt ?? Date.now()) + retention);
    const until = Math.max(...candidates);
    if ((await this.ctx.storage.getAlarm()) !== until) await this.ctx.storage.setAlarm(until);
  }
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
export function durableChatGate(namespace: DurableObjectNamespace<InviteState>): ChatGate {
  const stub = (keyId: string) => namespace.get(namespace.idFromName(keyId));
  return {
    acquire: (keyId, now) => stub(keyId).acquire(now.getTime()),
    release: (keyId, lease) => stub(keyId).release(lease),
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

/** 이번 달 채팅 몫 지출. 장부는 한국 시간 달(monthOf)로 나눈다 */
export function durableChatSpend(namespace: DurableObjectNamespace<ChatBudget>): ChatSpendReader {
  return {
    spent: (now) => namespace.get(namespace.idFromName(BUDGET_NAME)).spent(monthOf(now), now.getTime()),
  };
}

/**
 * 초대 링크의 바뀌는 상태(ADR-049). DO 이름이 곧 keyId 다. 만료는 KV 초대 레코드의 expiresAt(ISO)을 그대로 받는다.
 * 줄(durableChatGate)과 같은 DO 다
 */
export function durableInviteState(namespace: DurableObjectNamespace<InviteState>): InviteStateStore {
  const stub = (keyId: string) => namespace.get(namespace.idFromName(keyId));
  const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());
  return {
    read: async (keyId) => {
      const s = await stub(keyId).snapshot();
      return {
        used: s.used,
        ...(s.firstSeenAt !== undefined ? { firstSeenAt: iso(s.firstSeenAt) } : {}),
        ...(s.lastSeenAt !== undefined ? { lastSeenAt: iso(s.lastSeenAt) } : {}),
        ...(s.consent ? { consent: s.consent } : {}),
        ...(s.revokedAt !== undefined ? { revokedAt: iso(s.revokedAt) } : {}),
      };
    },
    recordVisit: (keyId, now, expiresAt, seedFirstSeenAt) =>
      stub(keyId).recordVisit(
        now.getTime(),
        Date.parse(expiresAt),
        seedFirstSeenAt === undefined ? undefined : Date.parse(seedFirstSeenAt),
      ),
    recordConsent: (keyId, items, now, expiresAt, seed) =>
      stub(keyId).recordConsent([...items], now.getTime(), Date.parse(expiresAt), seed),
    revoke: (keyId, now, expiresAt) => stub(keyId).revoke(now.getTime(), Date.parse(expiresAt)),
    countTurn: (keyId, lease, limit) => stub(keyId).countTurn(lease, limit),
    refundTurn: (keyId, lease) => stub(keyId).refundTurn(lease),
    reset: (keyId) => stub(keyId).reset(),
    erase: (keyId, now) => stub(keyId).erase(now.getTime()),
  };
}
