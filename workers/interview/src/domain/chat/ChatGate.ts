/**
 * 초대 링크(keyId) 하나의 채팅 처리를 한 줄로 세우는 규칙(PR #44 리뷰 H1, 2026-12-04 소유자 결정 A안).
 *
 * KV 는 읽기가 낡고 조건부 쓰기가 없어서, 같은 초대 링크로 동시에 들어온 질문들이 모두 "처리 중 아님", "5초 지남",
 * "턴 남음"을 보고 함께 모델에 닿을 수 있었다. 이 판정을 Durable Object 하나(초대 링크마다 하나) 안에서 하면
 * 읽고 판정하고 쓰는 사이에 다른 요청이 끼지 못한다. 이 파일은 그 판정만 담는 순수 함수다. 저장은 DO 가 한다.
 */
import { MIN_INTERVAL_MS } from "./ChatLimits";

/**
 * 잠금의 수명. 워커가 턴 도중에 죽으면 잠금을 풀 사람이 없어서 이 시간이 지나면 저절로 풀린다.
 * 한 턴은 모델 호출 세 번(각 600토큰)이라 보통 수십 초 안에 끝난다. 그보다 넉넉히 잡았다
 */
export const GATE_LEASE_MS = 120_000;

/**
 * 한 턴 전체(모델 호출 세 번까지)의 마감. 잠금 수명보다 짧아야, 잠금이 저절로 풀려 다음 질문이 들어올 때 앞 턴의
 * 상류 호출이 아직 돌고 있는 일이 없다(PR #44 재리뷰 N4). 마감이 지나면 상류를 끊고 실패한 턴으로 환불한다
 */
export const TURN_DEADLINE_MS = 100_000;

export interface GateState {
  /** 쓴 턴 수. 초대 링크의 쓴 턴 수는 이 값이 정본이다(ADR-049 결정 3). 턴을 소비할 때(counted) 올리고 포기한 턴은 되돌린다(refunded) */
  used: number;
  /** 처리 중인 턴의 잠금. 없으면 비어 있다 */
  lease?: string;
  /** 잠금이 저절로 풀리는 시각(epoch ms) */
  leaseUntil?: number;
  /** 마지막으로 질문을 받아들인 시각(epoch ms). 5초 간격 검사용 */
  lastAskedAt?: number;
  /**
   * 마지막으로 쓴 턴 수를 올린 잠금(C9K-500). 포기한 턴을 되돌릴 때 이 값과 같은 잠금만 한 번 되돌린다(refunded).
   * 같은 턴의 재시도나 세지 않은 턴의 되돌리기가 다른 턴 몫을 깎지 못하게 한다
   */
  countedLease?: string;
}

export type GateRefusal = "busy" | "too_soon";

/** 지금 새 턴을 받아들일 수 있는가. 처리 중이 먼저다(처리 중이면 간격과 상관없이 busy) */
export function gateRefusal(state: GateState, nowMs: number): GateRefusal | null {
  if (state.lease && (state.leaseUntil ?? 0) > nowMs) return "busy";
  if (state.lastAskedAt !== undefined) {
    const elapsed = nowMs - state.lastAskedAt;
    if (elapsed >= 0 && elapsed < MIN_INTERVAL_MS) return "too_soon";
  }
  return null;
}

/** 줄의 상태를 지우는 시각. 마지막으로 질문을 받아들인 때부터 90일이다(턴 기록과 같은 보관 기간, 동의 문구) */
export function gateRetainUntilMs(lastAskedAtMs: number, retentionDays: number): number {
  return lastAskedAtMs + retentionDays * 86_400_000;
}

/** 턴을 받아들인 뒤의 상태 */
export function acquired(state: GateState, lease: string, nowMs: number): GateState {
  return { ...state, lease, leaseUntil: nowMs + GATE_LEASE_MS, lastAskedAt: nowMs };
}

/** 이 잠금을 아직 쥐고 있는가. 상태가 지워졌거나(운영자의 기록 지우기) 남이 다시 잡았으면 false 다 */
export function holdsLease(state: GateState | undefined, lease: string): boolean {
  return state !== undefined && state.lease === lease;
}

/** 잠금을 푼 뒤의 상태. 다른 잠금(이미 만료되어 남이 다시 잡은 것)이면 그대로 둔다. 쓴 턴 수는 바꾸지 않는다(세는 것은 counted) */
export function released(state: GateState, lease: string): GateState {
  if (state.lease !== lease) return state;
  const next: GateState = { ...state };
  delete next.lease;
  delete next.leaseUntil;
  return next;
}

/** 턴을 세지 못한 이유. lost: 잠금이 사라졌다(운영자의 기록 지우기), revoked: 회수됐다, exhausted: 한도를 다 썼다 */
export type CountRefusal = "lost" | "revoked" | "exhausted";

/**
 * 턴 하나를 센 뒤의 상태(C9K-501). 이 잠금을 쥐고 있고, 회수되지 않았고, 쓴 턴 수가 한도 아래일 때만 하나 올리고
 * 이 잠금을 countedLease 로 남긴다. 확인과 증가가 한 번에 일어나야(DO 의 입력 게이트 안) 동시에 들어온 턴이 한도를 넘지 못한다.
 * 판정 순서는 UsagePolicy.denialOf 와 같다(회수가 먼저). 잠금이 사라졌으면 그보다도 먼저 거절한다
 */
export function counted(
  state: GateState,
  lease: string,
  limit: number,
  revoked: boolean,
): { ok: true; state: GateState } | { ok: false; reason: CountRefusal } {
  if (!holdsLease(state, lease)) return { ok: false, reason: "lost" };
  if (revoked) return { ok: false, reason: "revoked" };
  if (state.used >= limit) return { ok: false, reason: "exhausted" };
  return { ok: true, state: { ...state, used: state.used + 1, countedLease: lease } };
}

/**
 * 포기한 턴을 되돌린 뒤의 상태(C9K-500). 마지막으로 센 잠금과 같을 때만 사용 턴 수를 하나 내리고 표시를 지운다.
 * 그 밖(다른 턴, 이미 되돌림, 세지 않은 턴)은 그대로 둔다. 되돌렸으면 changed 가 true 다
 */
export function refunded(state: GateState, lease: string): { state: GateState; changed: boolean } {
  if (state.countedLease !== lease || state.used <= 0) return { state, changed: false };
  const next: GateState = { ...state, used: state.used - 1 };
  delete next.countedLease;
  return { state: next, changed: true };
}
