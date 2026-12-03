import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { rateLimitMiddleware } from "../../src/interfaces/http/rate-limit";
import type { AppEnv } from "../../src/interfaces/http/app";
import { containerFor } from "../../src/interfaces/http/container";
import { AppError } from "../../src/errors";

const FUTURE = new Date(Date.now() + 21 * 86400_000).toISOString();
const PAST = new Date(Date.now() - 1000).toISOString();

function appWithLimit(key: string, handler?: () => never) {
  const app = new Hono<AppEnv>();
  // 실앱에서는 createApp이 심어주는 것들. 미들웨어 단독 테스트라 여기서 직접 넣는다.
  app.use("/turn", async (c, next) => {
    c.set("container", containerFor(c.env));
    c.set("key", key);
    await next();
  });
  app.use("/turn", rateLimitMiddleware);
  app.get("/turn", (c) => (handler ? handler() : c.json({ ok: true })));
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
    // 집계는 턴마다 고유 키다. 키 하나를 지우는 것으로는 초기화되지 않는다
    for (const prefix of ["turn:invite:limited:", "turn:invite:bystander:", "turn:owner:me:"]) {
      const { keys } = await env.COUNTERS.list({ prefix });
      await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
    }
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
  /**
   * 상류가 지원하지 않는 지역으로 나가 403으로 잘리면 모델은 토큰을 만든 적이 없다.
   * 그때 턴을 그대로 차감하면 리뷰어가 답을 못 받고 한도만 잃는다 — 2026-08-31 실사고.
   */
  it("모델 호출이 실패하면 소비한 턴을 되돌린다", async () => {
    const boom = () => {
      throw new AppError("CLAUDE_API_ERROR", 502, "상류 오류");
    };
    const app = appWithLimit("invite:limited", boom as () => never);

    expect((await app.request("/turn", {}, env)).status).toBe(502);
    expect((await app.request("/turn", {}, env)).status).toBe(502);
    expect((await app.request("/turn", {}, env)).status).toBe(502);

    // 총량은 2인데 세 번 실패했다. 환불이 없으면 여기서 이미 429여야 한다.
    const usage = containerFor(env).usage;
    expect(await usage.read("invite:limited")).toEqual({ total: 0 });
    expect((await appWithLimit("invite:limited").request("/turn", {}, env)).status).toBe(200);
  });

  it("성공한 턴은 환불하지 않는다", async () => {
    const app = appWithLimit("invite:limited");
    expect((await app.request("/turn", {}, env)).status).toBe(200);
    expect(await containerFor(env).usage.read("invite:limited")).toEqual({ total: 1 });
  });

  /**
   * 환불이 "접두사에서 아무거나 하나"였다면 남의 턴을 지운다. 영수증으로 지목하는지
   * 확인한다 — 지워지는 건 실패한 그 턴 하나뿐이다.
   */
  it("환불은 다른 키의 집계를 건드리지 않는다", async () => {
    await seedReviewer("invite:bystander", { totalLimit: 5 });
    const usage = containerFor(env).usage;
    await usage.consume("invite:bystander", new Date(FUTURE));

    const boom = () => {
      throw new AppError("CLAUDE_API_ERROR", 502, "상류 오류");
    };
    await appWithLimit("invite:limited", boom as () => never).request("/turn", {}, env);

    expect(await usage.read("invite:bystander")).toEqual({ total: 1 });
  });

  it("owner는 환불할 것도 없다 (계량하지 않으므로)", async () => {
    const boom = () => {
      throw new AppError("CLAUDE_API_ERROR", 502, "상류 오류");
    };
    const res = await appWithLimit("owner:me", boom as () => never).request("/turn", {}, env);
    expect(res.status).toBe(502);
    const { keys } = await env.COUNTERS.list({ prefix: "turn:owner:me:" });
    expect(keys).toHaveLength(0);
  });

  it("reviewer 성공 턴은 이번 턴을 뺀 잔여를 x-turns-remaining 에 싣는다", async () => {
    const { totalLimit } = (await env.KEYS.get("invite:limited", "json")) as { totalLimit: number };
    const app = appWithLimit("invite:limited");
    let usedBefore = 0;
    const first = await app.request("/turn", {}, env);
    expect(first.headers.get("x-turns-remaining")).toBe(String(totalLimit - usedBefore - 1));
    usedBefore += 1;
    const second = await app.request("/turn", {}, env);
    expect(second.headers.get("x-turns-remaining")).toBe(String(totalLimit - usedBefore - 1));
  });

  it("마지막 허용 턴의 잔여 헤더는 0이다 (경계값)", async () => {
    const { totalLimit } = (await env.KEYS.get("invite:limited", "json")) as { totalLimit: number };
    const usage = containerFor(env).usage;
    for (let i = 0; i < totalLimit - 1; i += 1) {
      await usage.consume("invite:limited", new Date(FUTURE));
    }
    const res = await appWithLimit("invite:limited").request("/turn", {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-turns-remaining")).toBe("0");
  });

  it("owner 응답에는 잔여 헤더가 없다", async () => {
    const res = await appWithLimit("owner:me").request("/turn", {}, env);
    expect(res.headers.get("x-turns-remaining")).toBeNull();
  });

  it("환불된 턴(핸들러 실패)에는 잔여 헤더가 없다", async () => {
    const boom = () => {
      throw new AppError("CLAUDE_API_ERROR", 502, "상류 오류");
    };
    const res = await appWithLimit("invite:limited", boom as () => never).request("/turn", {}, env);
    expect(res.status).toBe(502);
    expect(res.headers.get("x-turns-remaining")).toBeNull();
  });

  it("한도 초과 429 응답에는 잔여 헤더가 없다", async () => {
    const { totalLimit } = (await env.KEYS.get("invite:limited", "json")) as { totalLimit: number };
    const usage = containerFor(env).usage;
    for (let i = 0; i < totalLimit; i += 1) {
      await usage.consume("invite:limited", new Date(FUTURE));
    }
    const res = await appWithLimit("invite:limited").request("/turn", {}, env);
    expect(res.status).toBe(429);
    expect(res.headers.get("x-turns-remaining")).toBeNull();
  });
});

describe("turnsRemaining 전달", () => {
  function appExposingTurnsRemaining(key: string) {
    const app = new Hono<AppEnv>();
    app.use("/turn", async (c, next) => {
      c.set("container", containerFor(c.env));
      c.set("key", key);
      await next();
    });
    app.use("/turn", rateLimitMiddleware);
    app.get("/turn", (c) => c.json({ turnsRemaining: c.get("turnsRemaining") }));
    app.onError((e, c) =>
      e instanceof AppError ? c.json({ error: e.code, message: e.message }, e.status as never) : c.json({ error: "X" }, 500),
    );
    return app;
  }

  beforeEach(async () => {
    await env.KEYS.put(
      "owner:me",
      JSON.stringify({ role: "owner", key: "owner:me", tier: "sonnet" }),
    );
    await seedReviewer("invite:limited");
    for (const prefix of ["turn:invite:limited:", "turn:owner:me:"]) {
      const { keys } = await env.COUNTERS.list({ prefix });
      await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
    }
  });

  it("reviewer 첫 턴: 핸들러가 받은 turnsRemaining 이 totalLimit-1 이고 헤더와 같다", async () => {
    const { totalLimit } = (await env.KEYS.get("invite:limited", "json")) as { totalLimit: number };
    const res = await appExposingTurnsRemaining("invite:limited").request("/turn", {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { turnsRemaining: number };
    expect(body.turnsRemaining).toBe(totalLimit - 1);
    expect(res.headers.get("x-turns-remaining")).toBe(String(totalLimit - 1));
  });

  it("reviewer 마지막 허용 턴(totalLimit-1 회 선소비): 핸들러가 받은 turnsRemaining 이 0이다 (경계값)", async () => {
    const { totalLimit } = (await env.KEYS.get("invite:limited", "json")) as { totalLimit: number };
    const usage = containerFor(env).usage;
    for (let i = 0; i < totalLimit - 1; i += 1) {
      await usage.consume("invite:limited", new Date(FUTURE));
    }
    const res = await appExposingTurnsRemaining("invite:limited").request("/turn", {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { turnsRemaining: number };
    expect(body.turnsRemaining).toBe(0);
  });

  it("owner: 핸들러가 받은 turnsRemaining 이 null 이고 헤더는 없다", async () => {
    const res = await appExposingTurnsRemaining("owner:me").request("/turn", {}, env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { turnsRemaining: number | null };
    expect(body.turnsRemaining).toBeNull();
    expect(res.headers.get("x-turns-remaining")).toBeNull();
  });
});

describe("환불 경로의 단계 (C9K-441 PR #33 리뷰)", () => {
  it("핸들러 오류 뒤 환불에서 난 처리되지 않은 오류는 stage=limit 로 남는다", async () => {
    const key = "invite:refund-stage";
    await seedReviewer(key);
    const stages: string[] = [];
    const app = new Hono<AppEnv>();
    app.use("/turn", async (c, next) => {
      const container = containerFor(c.env);
      c.set("container", {
        ...container,
        usage: {
          ...container.usage,
          // 동기로 던지면 rate-limit 의 .catch 에 닿지 않고 미들웨어 밖으로 나간다
          release: () => {
            throw new TypeError("refund failed");
          },
        },
      });
      c.set("key", key);
      await next();
    });
    app.use("/turn", rateLimitMiddleware);
    app.get("/turn", () => {
      throw new AppError("CLAUDE_API_ERROR", 502, "상류 오류");
    });
    app.onError((e, c) => {
      stages.push(`${e.name}:${c.get("stage")}`);
      return c.json({ error: "X" }, 500);
    });

    await app.request("/turn", {}, env);
    // 첫 줄은 핸들러의 오류, 둘째 줄이 환불(next() 뒤)에서 난 오류다
    expect(stages).toEqual(["AppError:handler", "TypeError:limit"]);
  });
});
