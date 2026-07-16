import type { MiddlewareHandler } from "hono";
import { verify } from "../lib/token";
import { AppError, type Env } from "../types";

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export const authMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const token = readCookie(c.req.header("cookie"), "trial_token");
  if (!token) throw new AppError("INVALID_KEY", 401, "인증 토큰이 없습니다");
  const key = await verify(token, c.env.TOKEN_SIGNING_SECRET);
  if (!key) throw new AppError("INVALID_KEY", 401, "인증 토큰이 유효하지 않습니다");
  c.set("key", key);
  await next();
};
