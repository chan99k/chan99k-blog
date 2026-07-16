import { Hono } from "hono";
import { getKey } from "../lib/kv";
import { sign } from "../lib/token";
import { AppError, type Env } from "../types";

const TOKEN_TTL_SEC = 86400;
const trial = new Hono<{ Bindings: Env }>();

trial.post("/api/trial/verify", async (c) => {
  const body = await c.req.json<{ key?: string }>().catch(() => ({}) as { key?: string });
  if (!body.key) throw new AppError("VALIDATION_ERROR", 400, "key가 필요합니다");

  const rec = await getKey(c.env, body.key);
  if (!rec) throw new AppError("INVALID_KEY", 401, "유효하지 않은 키입니다");

  const token = await sign(rec.key, c.env.TOKEN_SIGNING_SECRET, TOKEN_TTL_SEC);
  c.header(
    "Set-Cookie",
    `trial_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL_SEC}`,
  );
  return c.json({ tier: rec.tier, dailyRemaining: rec.dailyLimit, monthlyRemaining: rec.monthlyLimit });
});

export default trial;
