import { Hono } from "hono";
import { verifyTrialKey } from "../../../application/usecases/VerifyTrialKey";
import { sign } from "../../../infrastructure/crypto/token";
import { containerFor } from "../container";
import type { Env } from "../../../types";

const TOKEN_TTL_SEC = 86400;
const trial = new Hono<{ Bindings: Env }>();

trial.post("/api/trial/verify", async (c) => {
  const body = await c.req.json<{ key?: string }>().catch(() => ({}) as { key?: string });
  const record = await verifyTrialKey(containerFor(c.env), body.key);

  const token = await sign(record.key, c.env.TOKEN_SIGNING_SECRET, TOKEN_TTL_SEC);
  c.header(
    "Set-Cookie",
    `trial_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL_SEC}`,
  );
  return c.json({
    tier: record.tier,
    dailyRemaining: record.dailyLimit,
    monthlyRemaining: record.monthlyLimit,
  });
});

export default trial;
