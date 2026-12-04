import { isOwner } from "../../domain/access/KeyRecord";
import { decideUsage, type DenialReason } from "../../domain/access/UsagePolicy";
import { AppError } from "../../errors";
import type { KeyStore, TurnReceipt, UsageCounter } from "../ports";

const DENIAL_MESSAGE: Record<DenialReason, string> = {
  revoked: "회수된 초대 링크입니다",
  expired: "초대 링크가 만료되었습니다",
  exhausted: "초대 링크의 체험 턴을 모두 사용했습니다",
};

/**
 * 거절 사유를 details 에도 싣는다. 화면(채팅바)은 회수, 만료, 턴 소진을 문구 비교 없이 가려 안내한다
 */
function denial(reason: DenialReason): AppError {
  return new AppError("RATE_LIMITED", 429, DENIAL_MESSAGE[reason], { reason });
}

/**
 * 한 턴의 사용 허가를 소비한다. 허용되면 카운터를 올리고, 아니면 던진다.
 * 모델 호출 이전에 불려야 한다 — 비용이 새지 않는 유일한 위치다.
 *
 * owner는 카운터를 읽지도 쓰지도 않는다. 무제한이 "한도를 크게 잡은 것"이 아니라
 * "계량하지 않는 것"이어야, 나중에 한도 코드를 고쳐도 owner가 휩쓸리지 않는다.
 *
 * 영수증은 환불용이다. 모델을 부르지 못한 턴은 호출부가 이 영수증으로 소비를 되돌린다.
 *
 * turnsRemaining 은 이 턴을 소비한 뒤의 잔여다. 판정에 쓴 스냅숏에서 계산하므로 카운터를
 * 다시 읽지 않는다(KV list 는 무료 플랜 일일 한도에 걸린다). 동시 요청이 있으면 실제보다
 * 하나 이상 클 수 있다. Math.max 는 판정이 바뀌어도 0 아래로 내려가지 않게 막는다.
 *
 * owner 는 계량하지 않으니 null 이다.
 */
export async function consumeTurnAllowance(
  deps: { keys: KeyStore; usage: UsageCounter },
  key: string,
  now: Date,
  /**
   * 사용량의 바닥. KV 집계는 늦게 보일 수 있어서, 채팅은 초대 링크마다의 Durable Object 가 센 값을 넘긴다.
   * 판정은 둘 가운데 큰 쪽으로 한다. 면접은 넘기지 않는다(0)
   */
  usedFloor = 0,
): Promise<{ receipt: TurnReceipt; turnsRemaining: number } | null> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  if (isOwner(record)) {
    // 판정을 건너뛰지 않고 도메인에 물어본다 — 면제 규칙이 한곳(UsagePolicy)에만 있게.
    const decision = decideUsage(record, { total: 0 }, now);
    if (!decision.allowed) throw denial(decision.reason);
    return null;
  }

  const read = await deps.usage.read(key);
  const snapshot = { total: Math.max(read.total, usedFloor) };
  const decision = decideUsage(record, snapshot, now);
  if (!decision.allowed) throw denial(decision.reason);

  // reviewer 집계는 초대가 만료될 때까지만 의미가 있다.
  const receipt = await deps.usage.consume(key, new Date(record.expiresAt));
  // 같은 잔여 개념이 VerifyInvite.ts:46 에도 있다. 그쪽은 소비 전 시점이라 -1 이 없다 (한곳으로 모으는 일은 domain 몫)
  return { receipt, turnsRemaining: Math.max(0, record.totalLimit - snapshot.total - 1) };
}
