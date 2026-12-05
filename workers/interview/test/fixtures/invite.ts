import type {
  ChatGate,
  ChatRecordAdmin,
  InviteDirectory,
  InviteStateStore,
  KeyStore,
} from "../../src/application/ports";
import { inviteLinks, type InviteLinks } from "../../src/application/usecases/InviteLinks";
import type { KeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import { acquired, counted, gateRefusal, holdsLease, refunded, released, type GateState } from "../../src/domain/chat/ChatGate";
import { withConsent, type ChatConsent } from "../../src/domain/chat/Consent";

/**
 * 초대 링크 module 을 메모리에서 시험하는 세계. InviteState DO 와 같은 규칙(도메인의 ChatGate, Consent)을 그대로 쓴다.
 * DO 의 저장 모양(필드마다 따로)도 같다: 한 필드의 쓰기가 다른 필드를 덮지 않는다.
 * down 을 켜면 상태 저장소의 모든 호출이 실패한다(DO 장애). KV 레코드는 쓰기 횟수를 센다(module 은 쓰지 않아야 한다).
 */

export interface MemoryInviteState {
  gate?: GateState;
  visit?: { firstSeenAt: string; lastSeenAt: string };
  consent?: ChatConsent;
  revokedAt?: string;
  /** "초대 레코드까지 지우기" 뒤 회수만 남은 채 알람을 기다린다(InviteState 의 eraseAt) */
  erasing?: boolean;
}

export function inviteWorld(initial: KeyRecord[] = []) {
  const records = new Map<string, KeyRecord>(initial.map((r) => [r.key, r]));
  const states = new Map<string, MemoryInviteState>();
  const turns = new Map<string, number>();
  const calls: string[] = [];
  const control = { down: false, kvWrites: 0, keyReads: 0, hangVisit: false };

  const keys: KeyStore = {
    find: async (k) => {
      control.keyReads += 1;
      return records.get(k) ?? null;
    },
    save: async (r) => {
      control.kvWrites += 1;
      records.set(r.key, r);
    },
  };

  const directory: InviteDirectory = {
    list: async () => [...records.values()].filter((r): r is ReviewerKeyRecord => r.role === "reviewer"),
    remove: async (k) => {
      control.kvWrites += 1;
      records.delete(k);
    },
  };

  const chatRecords: ChatRecordAdmin = {
    listTurns: async () => [],
    listUnanswered: async () => [],
    removeTurns: async (k) => {
      calls.push(`removeTurns:${k}`);
      const n = turns.get(k) ?? 0;
      turns.delete(k);
      return n;
    },
  };

  const of = (k: string) => {
    const s = states.get(k) ?? {};
    states.set(k, s);
    return s;
  };
  const guard = (name: string) => {
    calls.push(name);
    if (control.down) throw new Error("InviteState 에 닿지 못했다");
  };

  const state: InviteStateStore = {
    read: async (k) => {
      guard("read");
      if (control.hangVisit) await new Promise((r) => setTimeout(r, 200));
      const s = states.get(k);
      return {
        used: s?.gate?.used ?? 0,
        ...(s?.visit ? { firstSeenAt: s.visit.firstSeenAt, lastSeenAt: s.visit.lastSeenAt } : {}),
        ...(s?.consent ? { consent: s.consent } : {}),
        ...(s?.revokedAt ? { revokedAt: s.revokedAt } : {}),
      };
    },
    recordVisit: async (k, now, _expiresAt, seed) => {
      guard("recordVisit");
      if (states.get(k)?.erasing) return;
      const s = of(k);
      s.visit = { firstSeenAt: s.visit?.firstSeenAt ?? seed ?? now.toISOString(), lastSeenAt: now.toISOString() };
    },
    recordConsent: async (k, items, now, _expiresAt, seed) => {
      guard("recordConsent");
      if (states.get(k)?.erasing) return withConsent(seed, [...items], now);
      const s = of(k);
      s.consent = withConsent(s.consent ?? seed, [...items], now);
      return s.consent;
    },
    revoke: async (k, now) => {
      guard("revoke");
      const s = of(k);
      s.revokedAt ??= now.toISOString();
    },
    countTurn: async (k, lease, limit) => {
      guard("countTurn");
      const s = states.get(k);
      if (s?.erasing) return { ok: false, reason: "revoked" };
      if (!s?.gate) return { ok: false, reason: "lost" };
      const result = counted(s.gate, lease, limit, s.revokedAt !== undefined);
      if (!result.ok) return result;
      s.gate = result.state;
      return { ok: true, used: result.state.used };
    },
    refundTurn: async (k, lease) => {
      guard("refundTurn");
      const s = states.get(k);
      if (!s?.gate) return false;
      const result = refunded(s.gate, lease);
      s.gate = result.state;
      return result.changed;
    },
    reset: async (k) => {
      guard("reset");
      const s = states.get(k);
      if (s) delete s.gate;
    },
    erase: async (k, now) => {
      guard("erase");
      // 회수만 남기고 나머지를 지운다. 알람(finishErase)이 모두 지운다
      states.set(k, { revokedAt: states.get(k)?.revokedAt ?? now.toISOString(), erasing: true });
    },
  };

  let seq = 0;
  const gate: ChatGate = {
    acquire: async (k, now) => {
      const s = of(k);
      const g = s.gate ?? { used: 0 };
      const refusal = gateRefusal(g, now.getTime());
      if (refusal) return { ok: false, reason: refusal };
      const lease = `lease${++seq}`;
      s.gate = acquired(g, lease, now.getTime());
      return { ok: true, lease, used: g.used };
    },
    release: async (k, lease) => {
      const s = states.get(k);
      if (!s?.gate || !holdsLease(s.gate, lease)) return false;
      s.gate = released(s.gate, lease);
      return true;
    },
  };

  const links: InviteLinks = inviteLinks({ keys, directory, state, chatRecords, visitTimeoutMs: 50 });

  /** 쓴 턴 수를 직접 맞춘다(앞선 턴들이 있었던 상황) */
  const setUsed = (k: string, used: number) => {
    const s = of(k);
    s.gate = { ...(s.gate ?? { used: 0 }), used };
  };

  /** 지우기 알람이 울린 뒤(5분 뒤) */
  const finishErase = (k: string) => {
    if (states.get(k)?.erasing) states.delete(k);
  };

  return { records, states, turns, calls, control, keys, directory, chatRecords, state, gate, links, setUsed, finishErase };
}
