import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { rateLimitMiddleware } from "../src/interfaces/http/rate-limit";
import type { AppEnv } from "../src/interfaces/http/app";
import { containerFor } from "../src/interfaces/http/container";
import { AppError } from "../src/errors";

const FUTURE = new Date(Date.now() + 21 * 86400_000).toISOString();
const PAST = new Date(Date.now() - 1000).toISOString();

function appWithLimit(key: string) {
  const app = new Hono<AppEnv>();
  // 실앱에서는 createApp이 심어주는 것들. 미들웨어 단독 테스트라 여기서 직접 넣는다.
  app.use("/turn", async (c, next) => {
    c.set("container", containerFor(c.env));
    c.set("key", key);
    await next();
  });
  app.use("/turn", rateLimitMiddleware);
  app.get("/turn", (c) => c.json({ ok: true }));
  app.onError((e, c) =>
    e instanceof AppError ? c.json({ error: e.code, message: e.message }, e.status as never) : c.json({ error: "X" }, 500),
  );
  return app;
}

async function seedReviewer(key: string, over: Record<string, unknown> = {}) {
  await env.KEYS.put(
    key,
    JSON.stringify({
      role: "reviewer",
      key,
      tier: "sonnet",
      company: "테스트회사",
      totalLimit: 2,
      expiresAt: FUTURE,
      issuedAt: new Date().toISOString(),
      ...over,
    }),
  );
}

describe("rateLimitMiddleware", () => {
  beforeEach(async () => {
    await env.KEYS.put(
      "owner:me",
      JSON.stringify({ role: "owner", key: "owner:me", tier: "sonnet" }),
    );
    await seedReviewer("invite:limited");
    await env.COUNTERS.delete("total:invite:limited");
  });

  it("reviewer는 총량까지 허용하고 그 다음을 막는다 (경계값)", async () => {
    const app = appWithLimit("invite:limited");
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 1/2
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 2/2
    const third = await app.request("/turn", {}, env);              // 3 > limit
    expect(third.status).toBe(429);
    expect((await third.json() as { error: string }).error).toBe("RATE_LIMITED");
  });

  it("owner는 무제한이다 — 총량 개념 자체가 적용되지 않는다", async () => {
    const app = appWithLimit("owner:me");
    for (let i = 0; i < 25; i++) {
      expect((await app.request("/turn", {}, env)).status).toBe(200);
    }
  });

  it("owner는 카운터를 아예 만들지 않는다 (계량 안 함)", async () => {
    const app = appWithLimit("owner:me");
    await app.request("/turn", {}, env);
    expect(await env.COUNTERS.get("total:owner:me")).toBeNull();
  });

  it("만료된 초대는 총량이 남아 있어도 막는다", async () => {
    await seedReviewer("invite:expired", { expiresAt: PAST });
    const res = await appWithLimit("invite:expired").request("/turn", {}, env);
    expect(res.status).toBe(429);
    expect((await res.json() as { message: string }).message).toContain("만료");
  });

  it("회수된 초대는 즉시 막는다", async () => {
    await seedReviewer("invite:revoked", { revoked: true });
    const res = await appWithLimit("invite:revoked").request("/turn", {}, env);
    expect(res.status).toBe(429);
    expect((await res.json() as { message: string }).message).toContain("회수");
  });

  it("키 레코드가 없으면 401", async () => {
    const res = await appWithLimit("ghost").request("/turn", {}, env);
    expect(res.status).toBe(401);
  });
});
