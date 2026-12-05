import { env, SELF } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { durableChatGate } from "../../src/infrastructure/chat/ChatDurableObjects";
import { sign } from "../../src/infrastructure/crypto/token";

const FUTURE = new Date(Date.now() + 21 * 86400_000).toISOString();

async function seed(key: string, over: Record<string, unknown> = {}) {
  await env.KEYS.put(
    key,
    JSON.stringify({
      role: "reviewer",
      key,
      tier: "sonnet",
      company: "우아한형제들",
      totalLimit: 15,
      expiresAt: FUTURE,
      issuedAt: new Date().toISOString(),
      ...over,
    }),
  );
}

async function post(invite: unknown) {
  return SELF.fetch("https://example.com/api/invite/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invite }),
  });
}

describe("POST /api/invite/verify", () => {
  beforeEach(async () => {
    await seed("invite:ok");
    // 집계는 턴마다 고유 키다. 키 하나를 지우는 것으로는 초기화되지 않는다
    const { keys } = await env.COUNTERS.list({ prefix: "turn:invite:ok:" });
    await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
  });

  it("유효한 초대를 받아들이고 httpOnly 쿠키를 심는다", async () => {
    const res = await post(await sign("invite:ok", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(200);

    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("trial_token=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    // 세션 쿠키가 초대의 것으로 바뀌므로 owner 표시는 지운다
    expect(cookie).toContain("owner_hint=; Secure; SameSite=Strict; Path=/; Max-Age=0");

    const body = await res.json() as { company: string; turnsRemaining: number; firstVisit: boolean };
    expect(body.company).toBe("우아한형제들");
    expect(body.turnsRemaining).toBe(15);
    expect(body.firstVisit).toBe(true);
  });

  it("남은 턴은 줄(InviteState)이 센 값을 하한으로 센다. 채팅 상태와 같은 숫자다 (C9K-487)", async () => {
    // KV 집계는 비어 있고 줄만 두 턴을 셌다(KV 가 방금 쓴 키를 늦게 보이는 상황)
    const gate = durableChatGate(env.INVITE_STATE!);
    for (let i = 0; i < 2; i++) {
      const at = new Date(Date.now() + i * 10_000);
      const got = await gate.acquire("invite:floor", at);
      if (!got.ok) throw new Error("줄에 서지 못했다");
      await gate.release("invite:floor", got.lease, true);
    }
    await seed("invite:floor", {
      consent: { transferAt: new Date().toISOString(), recordsAt: new Date().toISOString() },
    });
    const token = await sign("invite:floor", env.TOKEN_SIGNING_SECRET, 3600);

    const verified = (await (await post(token)).json()) as { turnsRemaining: number };
    expect(verified.turnsRemaining).toBe(13);

    const status = await SELF.fetch("https://example.com/api/chat/status", {
      headers: { cookie: `trial_token=${token}` },
    });
    expect(((await status.json()) as { turnsRemaining: number }).turnsRemaining).toBe(13);
  });

  it("최초 방문 시각을 레코드에 기록한다 (회사별 추적)", async () => {
    await post(await sign("invite:ok", env.TOKEN_SIGNING_SECRET, 3600));
    const rec = await env.KEYS.get<{ firstSeenAt?: string; lastSeenAt?: string }>("invite:ok", "json");
    expect(rec?.firstSeenAt).toBeTruthy();
    expect(rec?.lastSeenAt).toBeTruthy();
  });

  it("재방문은 firstVisit=false이고 firstSeenAt을 덮어쓰지 않는다", async () => {
    const token = await sign("invite:ok", env.TOKEN_SIGNING_SECRET, 3600);
    await post(token);
    const first = await env.KEYS.get<{ firstSeenAt: string }>("invite:ok", "json");

    const res = await post(token);
    expect((await res.json() as { firstVisit: boolean }).firstVisit).toBe(false);
    const again = await env.KEYS.get<{ firstSeenAt: string }>("invite:ok", "json");
    expect(again?.firstSeenAt).toBe(first?.firstSeenAt);
  });

  it("위조 서명을 401로 거부한다", async () => {
    const forged = await sign("invite:ok", "attacker-secret", 3600);
    const res = await post(forged);
    expect(res.status).toBe(401);
    expect((await res.json() as { error: string }).error).toBe("INVALID_INVITE");
  });

  it("토큰이 없으면 400", async () => {
    const res = await post(undefined);
    expect(res.status).toBe(400);
  });

  it("숫자형 invite를 400으로 거부한다", async () => {
    const res = await post(12345);
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("빈 문자열 invite를 400으로 거부한다", async () => {
    const res = await post("");
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("KV 레코드가 없는 토큰을 401로 거부한다 (서명은 유효해도)", async () => {
    const res = await post(await sign("invite:ghost", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(401);
  });

  it("회수된 초대를 403으로 거부한다", async () => {
    await seed("invite:revoked", { revoked: true });
    const res = await post(await sign("invite:revoked", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe("INVITE_REVOKED");
  });

  it("만료된 초대를 403으로 거부한다", async () => {
    await seed("invite:expired", { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const res = await post(await sign("invite:expired", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe("INVITE_EXPIRED");
  });

  it("owner 레코드를 가리키는 토큰으로는 통과할 수 없다 (tier 격리)", async () => {
    await env.KEYS.put(
      "owner:me",
      JSON.stringify({ role: "owner", key: "owner:me", tier: "sonnet" }),
    );
    const res = await post(await sign("owner:me", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(401);
  });
});
