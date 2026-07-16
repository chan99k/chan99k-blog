import type { MiddlewareHandler } from "hono";
import { getKey, getCounter, incrCounter } from "../lib/kv";
import { AppError, type Env } from "../types";

const DAY_TTL = 86400;
const MONTH_TTL = 31 * 86400;

export function dayKey(key: string, now: Date): string {
  return `day:${key}:${now.toISOString().slice(0, 10)}`;
}
export function monthKey(key: string, now: Date): string {
  return `month:${key}:${now.toISOString().slice(0, 7)}`;
}

export const rateLimitMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const key = c.get("key");
  const rec = await getKey(c.env, key);
  if (!rec) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  const now = new Date();
  const dKey = dayKey(key, now);
  const mKey = monthKey(key, now);

  if ((await getCounter(c.env, dKey)) >= rec.dailyLimit) {
    throw new AppError("RATE_LIMITED", 429, "일일 턴 한도를 초과했습니다");
  }
  if ((await getCounter(c.env, mKey)) >= rec.monthlyLimit) {
    throw new AppError("RATE_LIMITED", 429, "월간 턴 한도를 초과했습니다");
  }

  await incrCounter(c.env, dKey, DAY_TTL);
  await incrCounter(c.env, mKey, MONTH_TTL);
  await next();
};
