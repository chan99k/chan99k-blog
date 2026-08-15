import { decideUsage } from "../../domain/access/UsagePolicy";
import { AppError } from "../../errors";
import type { KeyStore, UsageCounter } from "../ports";

/**
 * 한 턴의 사용 허가를 소비한다. 허용되면 카운터를 올리고, 아니면 던진다.
 * 모델 호출 이전에 불려야 한다 — 비용이 새지 않는 유일한 위치다.
 */
export async function consumeTurnAllowance(
  deps: { keys: KeyStore; usage: UsageCounter },
  key: string,
  now: Date,
): Promise<void> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  const snapshot = await deps.usage.read(key, now);
  const decision = decideUsage(record, snapshot);
  if (!decision.allowed) {
    const label = decision.window === "day" ? "일일" : "월간";
    throw new AppError("RATE_LIMITED", 429, `${label} 턴 한도를 초과했습니다`);
  }

  await deps.usage.consume(key, decision.consume, now);
}
