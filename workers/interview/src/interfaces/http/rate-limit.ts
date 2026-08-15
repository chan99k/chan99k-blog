import type { MiddlewareHandler } from "hono";
import { consumeTurnAllowance } from "../../application/usecases/ConsumeTurnAllowance";
import { containerFor } from "./container";
import type { Env } from "../../types";

/**
 * 한도 판정 자체는 domain(UsagePolicy)이, 카운터 저장은 infrastructure가 한다.
 * 여기 남는 건 "언제 부르는가"뿐 — 모델 호출 라우트 앞이다.
 */
export const rateLimitMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const { keys, usage } = containerFor(c.env);
  await consumeTurnAllowance({ keys, usage }, c.get("key"), new Date());
  await next();
};
