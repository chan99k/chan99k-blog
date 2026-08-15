import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { rateLimitMiddleware } from "../src/interfaces/http/rate-limit";
import { AppError } from "../src/errors";
import type { Env } from "../src/types";

function appWithLimit(key: string) {
  const app = new Hono<{ Bindings: Env; Variables: { key: string } }>();
  app.use("/turn", async (c, next) => { c.set("key", key); await next(); });
  app.use("/turn", rateLimitMiddleware);
  app.get("/turn", (c) => c.json({ ok: true }));
  app.onError((e, c) =>
    e instanceof AppError ? c.json({ error: e.code }, e.status as never) : c.json({ error: "X" }, 500),
  );
  return app;
}

describe("rateLimitMiddleware", () => {
  beforeEach(async () => {
    await env.KEYS.put(
      "lim-1",
      JSON.stringify({ key: "lim-1", tier: "sonnet", dailyLimit: 2, monthlyLimit: 50 }),
    );
    // 월 경계 전용 키: 일 한도를 넉넉히 두어 3번째 429가 월 분기에서만 나오게 격리
    await env.KEYS.put(
      "mon-1",
      JSON.stringify({ key: "mon-1", tier: "sonnet", dailyLimit: 50, monthlyLimit: 2 }),
    );
  });

  it("allows turns up to the daily limit then blocks (경계값)", async () => {
    const app = appWithLimit("lim-1");
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 1
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 2
    const third = await app.request("/turn", {}, env);              // 3 > limit
    expect(third.status).toBe(429);
    expect((await third.json() as { error: string }).error).toBe("RATE_LIMITED");
  });

  it("blocks on the monthly limit even when the daily limit has room (경계값)", async () => {
    // dailyLimit=50, monthlyLimit=2 이므로 3번째 429는 일 분기가 아닌 월 분기에서만 발생
    const app = appWithLimit("mon-1");
    expect((await app.request("/turn", {}, env)).status).toBe(200); // month 1/2
    expect((await app.request("/turn", {}, env)).status).toBe(200); // month 2/2
    const third = await app.request("/turn", {}, env);              // month 3 > limit
    expect(third.status).toBe(429);
    expect((await third.json() as { error: string }).error).toBe("RATE_LIMITED");
  });

  it("rejects when the key record is missing", async () => {
    const res = await appWithLimit("ghost").request("/turn", {}, env);
    expect(res.status).toBe(401);
  });
});
