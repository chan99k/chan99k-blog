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
 * 한 턴의 사용 허가를 소비한다. 허용되면 카운터를 올리고, 아니면 던진다.
 * 모델 호출 이전에 불려야 한다 — 비용이 새지 않는 유일한 위치다.
 *
 * owner는 카운터를 읽지도 쓰지도 않는다. 무제한이 "한도를 크게 잡은 것"이 아니라
 * "계량하지 않는 것"이어야, 나중에 한도 코드를 고쳐도 owner가 휩쓸리지 않는다.
 *
 * 영수증을 돌려주는 이유는 환불이다. 모델을 부르지 못하고 실패한 턴은 청구할 근거가
 * 없으므로 호출부가 이 영수증으로 소비를 되돌린다. owner는 계량하지 않았으니 null이다.
 */
export async function consumeTurnAllowance(
  deps: { keys: KeyStore; usage: UsageCounter },
  key: string,
  now: Date,
): Promise<TurnReceipt | null> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  if (isOwner(record)) {
    // 판정을 건너뛰지 않고 도메인에 물어본다 — 면제 규칙이 한곳(UsagePolicy)에만 있게.
    const decision = decideUsage(record, { total: 0 }, now);
    if (!decision.allowed) throw new AppError("RATE_LIMITED", 429, DENIAL_MESSAGE[decision.reason]);
    return null;
  }

  const decision = decideUsage(record, await deps.usage.read(key), now);
  if (!decision.allowed) throw new AppError("RATE_LIMITED", 429, DENIAL_MESSAGE[decision.reason]);

  // reviewer 집계는 초대가 만료될 때까지만 의미가 있다.
  return deps.usage.consume(key, new Date(record.expiresAt));
}
