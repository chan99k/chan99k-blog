import { env, SELF, runInDurableObject } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { durableChatGate, durableInviteState } from "../../src/infrastructure/chat/ChatDurableObjects";
import { sign } from "../../src/infrastructure/crypto/token";

const FUTURE = new Date(Date.now() + 21 * 86400_000).toISOString();
const state = () => durableInviteState(env.INVITE_STATE!);

/** 테스트 사이에 초대 링크 상태를 모두 비운다(지우기 연산은 회수를 5분 남기므로 쓰지 않는다) */
const wipeState = (key: string) =>
  runInDurableObject(env.INVITE_STATE!.get(env.INVITE_STATE!.idFromName(key)), async (_i, s) => {
    await s.storage.deleteAlarm();
    await s.storage.deleteAll();
  });

async function seed(key: string, over: Record<string, unknown> = {}) {
  await env.KEYS.put(
    key,
    JSON.stringify({
      role: "reviewer",
      key,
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
    await wipeState("invite:ok");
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

  it("응답에 tier 와 열람 등급을 싣지 않는다. 기존 레코드에 tier 가 남아 있어도 문제없이 통과한다 (C9K-503)", async () => {
    await seed("invite:legacy-tier", { tier: "sonnet" });
    await wipeState("invite:legacy-tier");
    const res = await post(await sign("invite:legacy-tier", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["company", "expiresAt", "firstVisit", "turnsRemaining"]);
  });

  it("남은 턴은 초대 링크 상태(InviteState)의 쓴 턴 수로 센다. 채팅 상태와 같은 숫자다 (ADR-049)", async () => {
    const gate = durableChatGate(env.INVITE_STATE!);
    for (let i = 0; i < 2; i++) {
      const at = new Date(Date.now() + i * 10_000);
      const got = await gate.acquire("invite:floor", at);
      if (!got.ok) throw new Error("줄에 서지 못했다");
      expect(await state().countTurn("invite:floor", got.lease, 15)).toEqual({ ok: true, used: i + 1 });
      await gate.release("invite:floor", got.lease);
    }
    await seed("invite:floor", {
      consent: { transferAt: new Date().toISOString(), recordsAt: new Date().toISOString() },
    });
    // 예전 영수증(COUNTERS turn:)은 더 읽지 않는다
    await env.COUNTERS.put(`turn:invite:floor:${crypto.randomUUID()}`, "1");
    const token = await sign("invite:floor", env.TOKEN_SIGNING_SECRET, 3600);
    const verified = (await (await post(token)).json()) as { turnsRemaining: number };
    expect(verified.turnsRemaining).toBe(13);

    const status = await SELF.fetch("https://example.com/api/chat/status", {
      headers: { cookie: `trial_token=${token}` },
    });
    expect(((await status.json()) as { turnsRemaining: number }).turnsRemaining).toBe(13);
  });

  it("방문 시각은 초대 링크 상태에 적고 KV 레코드는 다시 쓰지 않는다 (ADR-049)", async () => {
    const before = await env.KEYS.get("invite:ok");
    await post(await sign("invite:ok", env.TOKEN_SIGNING_SECRET, 3600));
    const visited = await state().read("invite:ok");
    expect(visited.firstSeenAt).toBeTruthy();
    expect(visited.lastSeenAt).toBeTruthy();
    expect(await env.KEYS.get("invite:ok")).toBe(before);
  });

  it("재방문은 firstVisit=false이고 firstSeenAt을 덮어쓰지 않는다", async () => {
    const token = await sign("invite:ok", env.TOKEN_SIGNING_SECRET, 3600);
    await post(token);
    const first = await state().read("invite:ok");

    const res = await post(token);
    expect((await res.json() as { firstVisit: boolean }).firstVisit).toBe(false);
    expect((await state().read("invite:ok")).firstSeenAt).toBe(first.firstSeenAt);
  });

  it("C9K-501 이전 레코드에 남은 처음 방문 시각을 대신 읽고 상태로 옮긴다", async () => {
    await seed("invite:legacy-visit", { firstSeenAt: "2026-11-01T00:00:00.000Z", lastSeenAt: "2026-11-02T00:00:00.000Z" });
    await wipeState("invite:legacy-visit");
    const res = await post(await sign("invite:legacy-visit", env.TOKEN_SIGNING_SECRET, 3600));
    expect((await res.json() as { firstVisit: boolean }).firstVisit).toBe(false);
    const visited = await state().read("invite:legacy-visit");
    expect(visited.firstSeenAt).toBe("2026-11-01T00:00:00.000Z");
    expect(visited.lastSeenAt).not.toBe("2026-11-02T00:00:00.000Z");
  });

  it("상태에서 회수된 초대를 403으로 거부한다 (레코드에는 revoked 가 없다)", async () => {
    await seed("invite:state-revoked");
    await state().revoke("invite:state-revoked", new Date(), FUTURE);
    const res = await post(await sign("invite:state-revoked", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe("INVITE_REVOKED");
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

  it("손으로 회수된(레코드의 revoked) 초대를 403으로 거부한다", async () => {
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
      JSON.stringify({ role: "owner", key: "owner:me" }),
    );
    const res = await post(await sign("owner:me", env.TOKEN_SIGNING_SECRET, 3600));
    expect(res.status).toBe(401);
  });
});
