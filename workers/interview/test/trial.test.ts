import { env, SELF } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

beforeAll(async () => {
  await env.KEYS.put(
    "guest-1",
    JSON.stringify({ key: "guest-1", tier: "sonnet", dailyLimit: 15, monthlyLimit: 50 }),
  );
});

describe("POST /api/trial/verify", () => {
  it("accepts a valid key and sets an httpOnly cookie", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "guest-1" }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("trial_token=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect((await res.json() as { tier: string }).tier).toBe("sonnet");
  });

  it("rejects an unknown key with 401 INVALID_KEY", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "does-not-exist" }),
    });
    expect(res.status).toBe(401);
    expect((await res.json() as { error: string }).error).toBe("INVALID_KEY");
  });

  it("rejects a missing key with 400 VALIDATION_ERROR", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
