import type { MiddlewareHandler } from "hono";
import { isOwner } from "../../domain/access/KeyRecord";
import { AppError } from "../../errors";
import type { AppEnv } from "./app";

/**
 * owner만 통과시킨다. authMiddleware 뒤에 둔다.
 * 키 이름(`owner:` 접두사)이 아니라 KEYS의 레코드를 본다. 이름 규칙은 발급 경로가 지키는
 * 관례일 뿐이고, 역할의 원본은 레코드다. reviewer는 여기서 멈춰 DRILLS를 한 번도 읽지 않는다.
 */
export const ownerOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("stage", "auth");
  const record = await c.get("container").keys.find(c.get("key"));
  if (!record || !isOwner(record)) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "owner만 사용할 수 있습니다");
  }
  c.set("stage", "handler");
  await next();
};
