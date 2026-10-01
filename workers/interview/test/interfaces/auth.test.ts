import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { authMiddleware } from "../../src/interfaces/http/auth";
import { sign } from "../../src/infrastructure/crypto/token";
import { AppError } from "../../src/errors";
import type { Env } from "../../src/types";

function appWithAuth() {
  const app = new Hono<{ Bindings: Env; Variables: { key: string } }>();
  app.use("/guarded", authMiddleware);
  app.get("/guarded", (c) => c.json({ key: c.get("key") }));
  app.onError((e, c) =>
    e instanceof AppError ? c.json({ error: e.code }, e.status as never) : c.json({ error: "X" }, 500),
  );
  return app;
}

describe("authMiddleware", () => {
  it("passes with a valid cookie and exposes the key", async () => {
    const token = await sign("owner:me", env.TOKEN_SIGNING_SECRET);
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${token}` } },
      env,
    );
    expect(res.status).toBe(200);
    expect((await res.json() as { key: string }).key).toBe("owner:me");
  });

  it("rejects when no cookie is present (키 없음)", async () => {
    const res = await appWithAuth().request("/guarded", {}, env);
    expect(res.status).toBe(401);
  });

  it("rejects a forged token (위조)", async () => {
    const forged = await sign("owner:me", "attacker-secret");
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${forged}` } },
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects an expired token (만료)", async () => {
    const expired = await sign("owner:me", env.TOKEN_SIGNING_SECRET, -1);
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${expired}` } },
      env,
    );
    expect(res.status).toBe(401);
  });
});
