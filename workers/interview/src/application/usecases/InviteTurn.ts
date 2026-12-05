import { isOwner, type ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import {
  closedReason,
  decideUsage,
  remainingTurns,
  usedTurns,
  type DenialReason,
} from "../../domain/access/UsagePolicy";
import { CHAT_BUDGET_KRW, chatCeiling, crossedAlerts } from "../../domain/budget/BudgetPolicy";
import { canAsk } from "../../domain/chat/Consent";
import { turnReserveKrw } from "../../domain/chat/Estimates";
import { AppError } from "../../errors";
import type {
  BudgetLedger,
  ChatGate,
  ChatGateTally,
  ChatLedger,
  KeyStore,
  Notifier,
  TurnReceipt,
  UsageCounter,
} from "../ports";

/**
 * 초대 턴(C9K-487). 초대 링크로 묻는 채팅 한 턴의 정책, 남은 턴, 자원을 한곳에 모은다.
 *
 * 읽는 쪽: 남은 턴은 `remainingInviteTurns` 하나로 센다. 초대 확인(VerifyInvite), 채팅 상태와 동의(ChatConsent)가 쓰고,
 * 채팅 한 턴(AnswerChat)은 `secure` 가 같은 규칙(UsagePolicy.usedTurns, 줄이 센 값이 하한)으로 센다.
 * 예전에는 초대 확인과 채팅 상태가 KV 집계만 읽어서, 줄이 센 값이 더 클 때 채팅 턴과 다른 숫자를 냈다.
 *
 * 쓰는 쪽: 한 턴은 세 자원을 잡는다. 초대 링크의 줄(ChatGate 임대, ADR-046), 채팅 몫 예산 예약(ChatLedger, ADR-046),
 * 턴 영수증(UsageCounter, ADR-041). 잡는 순서와 되돌리는 길은 이 파일만 안다. 부르는 쪽(AnswerChat)은
 * `enterInviteTurn` -> `secure` -> 모델 -> `complete(비용)` 또는 `abandon(비용)` 만 부른다. 끝내는 길은 그 둘뿐이고,
 * 먼저 불린 쪽만 일한다. 그래서 끊김과 정상 종료가 겹쳐도 예약과 턴은 정확히 한 번 정산되거나 환불된다(PR #44 리뷰 M1, N3).
 */

const DENIAL_MESSAGE: Record<DenialReason, string> = {
  revoked: "회수된 초대 링크입니다",
  expired: "초대 링크가 만료되었습니다",
  exhausted: "초대 링크의 체험 턴을 모두 사용했습니다",
};

// ─────────────────────────────────────────────────────────────
// 읽는 쪽: 정책 확인과 남은 턴
// ─────────────────────────────────────────────────────────────

/**
 * 닫힌 초대(회수, 만료)를 403 으로 막는다. 초대 확인과 동의 기록이 쓴다. 판정은 UsagePolicy.closedReason 이
 * 하고(decideUsage 와 같은 순서), 여기는 오류 코드만 붙인다. 채팅 턴은 같은 판정을 429 RATE_LIMITED 로 낸다(secure)
 */
export function assertInviteOpen(record: ReviewerKeyRecord, now: Date): void {
  const closed = closedReason(record, now);
  if (closed === "revoked") throw new AppError("INVITE_REVOKED", 403, DENIAL_MESSAGE.revoked);
  if (closed === "expired") throw new AppError("INVITE_EXPIRED", 403, DENIAL_MESSAGE.expired);
}

/**
 * 줄이 센 사용 턴 수를 기다리는 상한(ms). 넘으면 KV 집계만으로 센다. 초대 확인과 채팅 상태가 DO 지연에 묶이지 않게 한다.
 * 줄을 읽기 전(C9K-487 이전)과 같은 결과로 떨어질 뿐이고, 턴 판정(secure)은 이 값을 쓰지 않는다(줄 임대가 준 값을 쓴다)
 */
export const GATE_TALLY_TIMEOUT_MS = 800;

export interface TurnTallyDeps {
  usage: UsageCounter;
  /** 줄이 센 사용 턴 수. 없으면(바인딩 없음, 로컬 연습 런타임) KV 집계만 본다 */
  gateTally?: ChatGateTally;
}

/**
 * 지금 남은 턴. 0 아래로 내려가지 않는다. 쓴 턴은 KV 집계와 줄이 센 값 가운데 큰 쪽이다(UsagePolicy.usedTurns).
 * 줄을 읽지 못하거나 timeoutMs 안에 답이 없으면 KV 집계만으로 센다. 초대 확인이 줄 하나의 실패나 지연으로 막히지 않게
 * 한다(줄을 읽기 전과 같은 결과다). timeoutMs 는 테스트가 짧게 줄 때만 넘긴다
 */
export async function remainingInviteTurns(
  deps: TurnTallyDeps,
  record: ReviewerKeyRecord,
  timeoutMs = GATE_TALLY_TIMEOUT_MS,
): Promise<number> {
  const [counted, gated] = await Promise.all([
    deps.usage.read(record.key),
    deps.gateTally ? gateUsedWithin(deps.gateTally, record.key, timeoutMs) : Promise.resolve(0),
  ]);
  return remainingTurns(record, usedTurns(counted.total, gated));
}

/** 줄이 센 값. 실패하거나 timeoutMs 를 넘기면 0(하한 없음)이다. 늦게 온 답은 버린다 */
async function gateUsedWithin(tally: ChatGateTally, key: string, timeoutMs: number): Promise<number> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<number>((resolve) => {
    timer = setTimeout(() => resolve(0), timeoutMs);
  });
  try {
    return await Promise.race([tally.used(key).catch(() => 0), late]);
  } finally {
    clearTimeout(timer);
  }
}

// ─────────────────────────────────────────────────────────────
// 쓰는 쪽: 세 자원과 턴을 끝내는 길
// ─────────────────────────────────────────────────────────────

export interface InviteTurnDeps {
  keys: KeyStore;
  usage: UsageCounter;
  /** 면접 몫. 합계 상한을 보려고 읽기만 한다 */
  budget: BudgetLedger;
  chatLedger: ChatLedger;
  chatGate: ChatGate;
  notifier: Notifier;
}

export interface InviteTurnOptions {
  key: string;
  now: Date;
  /**
   * 요청 자체의 업무 규칙(예: 선택 첨부의 문단 수). 키 레코드와 동의를 확인한 뒤, 줄에 서기 전에 부른다. 던지면 그대로
   * 전해지고 잡은 것이 없다. 업무 규칙 판정(첨부의 문단 수와 중복)을 동의 확인 뒤에 두려고 이 자리에 둔다(C9K-472).
   * 요청 모양만 보는 형식 검사(interfaces)는 이보다 앞에서 400 을 낼 수 있다
   */
  validate?: () => void;
  /** 정산과 알림이 실패했을 때. 턴은 그대로 끝난다. 무엇이 실패했는지만 받는다 */
  onSideEffectFailure?: (what: "alert" | "settle") => void;
}

export interface InviteTurn {
  /** reviewer 턴인가. owner 는 계량하지 않는다 */
  readonly reviewer: boolean;
  /** complete 나 abandon 으로 이미 끝났는가 */
  readonly finished: boolean;
  /**
   * 턴 기록을 써도 되는가. complete 가 줄을 비울 때 이 턴의 잠금이 이미 사라졌으면(운영자가 그사이 기록을 지웠다) false 다.
   * 그때 기록을 쓰면 지운 뒤에 chat-turn 이 하나 다시 생긴다(C9K-471). complete 전에는 false 다
   */
  readonly recordable: boolean;
  /**
   * 예산을 예약하고 턴을 소비한다. 돌려주는 값은 이 턴을 쓴 뒤 남은 턴이다(owner 는 null).
   * 예약액은 첨부 글자 수(attachedChars)를 반영한다(Estimates.turnReserveKrw, C9K-472).
   * 실패하면 이 안에서 잡은 것(예약)만 되돌리고 던진다. 줄은 잡은 채로 남으니 부른 쪽이 abandon 한다
   */
  secure(options?: { attachedChars?: number }): Promise<number | null>;
  /**
   * 정상 종료. 비용으로 예약을 정산하고(알림 비율을 넘으면 알린다), 줄을 비우며 턴을 쓴 것으로 센다.
   * 이미 끝났으면(abandon 이 먼저 돌았으면) 아무것도 하지 않고 false 다. 그때 부른 쪽은 답을 내보내지 않는다
   */
  complete(costKrw: number): Promise<boolean>;
  /**
   * 포기, 실패, 끊김. 턴을 환불하고 예약은 알려진 비용으로 정산한다(비용이 0 이면 되돌린다). 줄을 비운다.
   * secure 전이면 줄만 비운다. 이미 끝났으면 아무것도 하지 않는다. 여러 번 불러도 한 번만 일한다
   */
  abandon(costKrw?: number): Promise<void>;
}

/**
 * 초대 턴에 들어간다. 키 레코드와 동의를 보고 초대 링크의 줄에 선다(처리 중 1건, 5초 간격).
 * 줄에 선 뒤로는 어떤 길로 끝나든 complete 나 abandon 이 줄을 비운다. 그 전에 던지면 잡은 것이 없다.
 *
 * 순서가 비용 방어선이다(ADR-045, ADR-046). 이 함수 -> (부른 쪽의 자료 준비) -> secure -> 모델.
 * 턴은 secure 에서, 검사를 다 통과한 뒤에 소비한다. 그래서 거절된 요청이 턴을 깎지 않는다.
 */
export async function enterInviteTurn(deps: InviteTurnDeps, options: InviteTurnOptions): Promise<InviteTurn> {
  const { key, now } = options;
  const side = options.onSideEffectFailure ?? (() => undefined);

  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  const reviewer = !isOwner(record);
  if (reviewer && !canAsk(record.consent)) {
    throw new AppError("CONSENT_REQUIRED", 403, "자유 질문 전에 두 항목의 동의가 필요합니다");
  }
  options.validate?.();

  const gate = await deps.chatGate.acquire(key, now);
  if (!gate.ok) {
    if (gate.reason === "busy") {
      throw new AppError("CHAT_BUSY", 429, "앞의 질문에 답하는 중입니다. 답이 끝난 뒤에 보내 주세요");
    }
    throw new AppError("TOO_SOON", 429, "질문은 5초에 한 번 보낼 수 있습니다");
  }
  const lease = gate.lease;

  let state: "entered" | "secured" | "finished" = "entered";
  let reservation: string | null = null;
  let receipt: TurnReceipt | null = null;

  let recordable = false;

  // 줄과 예약 해제는 실패해도 턴을 바꾸지 않는다. 줄은 수명(GATE_LEASE_MS)이 지나면 저절로 풀린다.
  // 돌려주는 값은 잠금을 쥐고 있었는가다. 해제 자체가 실패하면 알 수 없으니 쥐고 있었던 것으로 본다(예전처럼 기록한다)
  const leaveGate = (consumed: boolean) => deps.chatGate.release(key, lease, consumed).catch(() => true);
  const releaseReservation = (r: string) => deps.chatLedger.release(r).catch(() => undefined);

  return {
    reviewer,
    get finished() {
      return state === "finished";
    },
    get recordable() {
      return recordable;
    },

    async secure(secureOptions) {
      // 성공한 뒤의 재호출만 막는다. 실패하면 상태가 entered 로 남아 다시 부를 수 있지만, 부르는 쪽(AnswerChat)은
      // 실패하면 곧바로 abandon 하므로 그 길을 쓰지 않는다
      if (state !== "entered") throw new Error("secure 는 줄에 선 직후 한 번만 부른다");
      const ceiling = chatCeiling(await deps.budget.spent(now));
      const reserved = await deps.chatLedger.tryReserve(turnReserveKrw(secureOptions?.attachedChars), now, ceiling);
      if (!reserved) {
        throw new AppError("BUDGET_EXCEEDED", 503, "이번 달 채팅 예산을 다 썼습니다. 검색과 미리 쓴 답은 쓸 수 있습니다");
      }
      let allowance: { receipt: TurnReceipt; turnsRemaining: number } | null;
      try {
        // 여기서부터 턴이 걸린다. 줄이 센 사용 턴 수를 바닥으로 판정한다(KV 집계가 늦게 보여도 넘지 않게)
        allowance = await consumeTurn(deps, key, now, gate.used);
      } catch (error) {
        await releaseReservation(reserved);
        throw error;
      }
      reservation = reserved;
      receipt = allowance ? allowance.receipt : null;
      state = "secured";
      return allowance ? allowance.turnsRemaining : null;
    },

    async complete(costKrw) {
      if (state === "finished") return false;
      if (state !== "secured" || reservation === null) throw new Error("complete 는 secure 뒤에만 부른다");
      // 기다리기 전에 끝난 것으로 둔다. 그사이 들어온 abandon 은 아무것도 하지 않는다(두 번 정산하지 않게, PR #44 재리뷰 N3)
      state = "finished";
      await settleAndAlert(deps, reservation, costKrw, side);
      // 턴을 썼으면 줄의 사용 턴 수를 올린다. 잠금이 이미 사라졌으면(기록 지우기) 기록하지 않는다
      recordable = await leaveGate(receipt !== null);
      return true;
    },

    async abandon(costKrw = 0) {
      if (state === "finished") return;
      const was = state;
      state = "finished";
      if (was === "secured" && reservation !== null) {
        if (receipt !== null) await deps.usage.release(receipt).catch(() => undefined);
        if (costKrw > 0) await deps.chatLedger.settle(reservation, costKrw).catch(() => side("settle"));
        else await releaseReservation(reservation);
      }
      await leaveGate(false);
    },
  };
}

/**
 * 한 턴의 사용 허가를 소비한다. 허용되면 카운터를 올리고, 아니면 429 RATE_LIMITED 로 던진다(사유는 details 에).
 * 모델 호출 이전에 불려야 한다. 비용이 새지 않는 유일한 위치다.
 *
 * owner 는 카운터를 읽지도 쓰지도 않는다. 무제한이 "한도를 크게 잡은 것"이 아니라 "계량하지 않는 것"이어야,
 * 나중에 한도 코드를 고쳐도 owner 가 휩쓸리지 않는다. 그래서 owner 는 null 이다.
 *
 * 키 레코드를 다시 읽는다. 줄에 선 뒤 자료를 준비하는 사이 회수된 초대를 여기서 막는다.
 * 남은 턴은 판정에 쓴 스냅숏에서 계산하므로 카운터를 다시 읽지 않는다(KV list 는 무료 플랜 일일 한도에 걸린다).
 */
async function consumeTurn(
  deps: { keys: KeyStore; usage: UsageCounter },
  key: string,
  now: Date,
  /** 줄이 센 사용 턴 수. KV 집계는 늦게 보일 수 있어서 둘 가운데 큰 쪽으로 판정한다 */
  usedFloor: number,
): Promise<{ receipt: TurnReceipt; turnsRemaining: number } | null> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  if (isOwner(record)) {
    // 판정을 건너뛰지 않고 도메인에 물어본다. 면제 규칙이 한곳(UsagePolicy)에만 있게
    const decision = decideUsage(record, { total: 0 }, now);
    if (!decision.allowed) throw denial(decision.reason);
    return null;
  }

  const used = usedTurns((await deps.usage.read(key)).total, usedFloor);
  const decision = decideUsage(record, { total: used }, now);
  if (!decision.allowed) throw denial(decision.reason);

  // reviewer 집계는 초대가 만료될 때까지만 의미가 있다
  const receipt = await deps.usage.consume(key, new Date(record.expiresAt));
  // 이 턴을 쓴 뒤의 잔여다. 쓰기 전 잔여(remainingInviteTurns)와 같은 규칙에서 이번 턴 하나를 뺀다
  return { receipt, turnsRemaining: remainingTurns(record, used + 1) };
}

/** 거절 사유를 details 에도 싣는다. 화면(채팅바)은 회수, 만료, 턴 소진을 문구 비교 없이 가려 안내한다 */
function denial(reason: DenialReason): AppError {
  return new AppError("RATE_LIMITED", 429, DENIAL_MESSAGE[reason], { reason });
}

/**
 * 정산하고 알림 비율을 넘었는지 본다. 넘기 전과 뒤의 금액은 장부(전역 Durable Object)가 정산과 함께 돌려준 값이라
 * 동시에 정산한 다른 턴과 겹쳐도 비율을 한 번만 넘는다(PR #44 리뷰 L4, H1).
 */
async function settleAndAlert(
  deps: { chatLedger: ChatLedger; notifier: Notifier },
  reservation: string,
  cost: number,
  side: (what: "alert" | "settle") => void,
) {
  let before: number;
  try {
    ({ beforeKrw: before } = await deps.chatLedger.settle(reservation, cost));
  } catch {
    side("settle");
    return;
  }
  for (const ratio of crossedAlerts(CHAT_BUDGET_KRW, before, before + cost)) {
    const text = `[chat] 이번 달 채팅 예산의 ${Math.round(ratio * 100)}%를 썼습니다 (${Math.round(before + cost)}원 / ${CHAT_BUDGET_KRW}원)`;
    await deps.notifier.notify({ text }).catch(() => side("alert"));
  }
}
