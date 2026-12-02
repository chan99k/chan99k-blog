import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

const TEAM = "test-team.cloudflareaccess.com";
const AUD = "test-aud-tag";
const KID = "test-kid-1";

let keyPair: CryptoKeyPair;
let jwks: string;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function makeJwt(email: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const header = enc({ alg: "RS256", kid: KID });
  const payload = enc({ aud: [AUD], email, iss: `https://${TEAM}`, exp: nowSec + 3600 });
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

function mockJwks() {
  fetchMock
    .get(`https://${TEAM}`)
    .intercept({ path: "/cdn-cgi/access/certs", method: "GET" })
    .reply(200, jwks, { headers: { "content-type": "application/json" } });
}

beforeAll(async () => {
  keyPair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pub = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as { kty: string; n: string; e: string };
  jwks = JSON.stringify({ keys: [{ kid: KID, alg: "RS256", kty: pub.kty, n: pub.n, e: pub.e }] });

  fetchMock.activate();
  fetchMock.disableNetConnect();
});

describe("GET /admin (owner 진입)", () => {
  it("Access JWT가 유효하면 owner 쿠키를 심고 / 로 리다이렉트한다", async () => {
    mockJwks();
    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": await makeJwt("me@example.com") },
      redirect: "manual",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("trial_token=");
    expect(cookie).toContain("HttpOnly");
  });

  it("세션 쿠키 옆에 화면이 읽는 owner 표시를 심는다. 표시에는 토큰이 없다", async () => {
    mockJwks();
    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": await makeJwt("me@example.com") },
      redirect: "manual",
    });
    // 두 쿠키 모두 값에 쉼표가 없어, 합쳐진 헤더를 쉼표로 다시 나눌 수 있다
    const cookies = (res.headers.get("set-cookie") ?? "").split(", ");
    const session = cookies.find((c) => c.startsWith("trial_token="));
    const hint = cookies.find((c) => c.startsWith("owner_hint="));
    expect(session).toContain("HttpOnly");
    expect(hint).toBe("owner_hint=1; Secure; SameSite=Strict; Path=/; Max-Age=86400");
    // 화면이 읽어야 하므로 HttpOnly 가 아니다. 그래서 값에 아무것도 싣지 않는다
    expect(hint).not.toContain("HttpOnly");
  });

  it("owner 가 아닌 이메일에는 표시도 심지 않는다", async () => {
    mockJwks();
    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": await makeJwt("someone-else@example.com") },
      redirect: "manual",
    });
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("owner 레코드를 자동 생성한다 (수동 시딩 불필요)", async () => {
    mockJwks();
    await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": await makeJwt("me@example.com") },
      redirect: "manual",
    });
    const rec = await env.KEYS.get<{ role: string }>("owner:me@example.com", "json");
    expect(rec?.role).toBe("owner");
  });

  it("JWT 없이는 401 — 헤더만으로는 절대 통과하지 못한다 (Access 미설정 대비)", async () => {
    // Access가 이 경로에 안 걸려 있을 때 공격자가 이메일 헤더만 위조하는 시나리오.
    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-authenticated-user-email": "me@example.com" },
      redirect: "manual",
    });
    expect(res.status).toBe(401);
    expect((await res.json() as { error: string }).error).toBe("ACCESS_REQUIRED");
  });

  it("서명이 위조된 JWT를 401로 거부한다", async () => {
    mockJwks();
    const attacker = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const real = keyPair;
    keyPair = attacker;
    const forged = await makeJwt("me@example.com");
    keyPair = real;

    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": forged },
      redirect: "manual",
    });
    expect(res.status).toBe(401);
  });

  it("Access는 통과했지만 owner가 아닌 이메일은 403", async () => {
    mockJwks();
    const res = await SELF.fetch("https://example.com/admin", {
      headers: { "cf-access-jwt-assertion": await makeJwt("someone-else@example.com") },
      redirect: "manual",
    });
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe("ACCESS_FORBIDDEN");
  });

  it("next 가 있으면 원래 가려던 주소로 돌려보낸다", async () => {
    mockJwks();
    const res = await SELF.fetch(
      `https://example.com/admin?next=${encodeURIComponent("/interview?q=2026-12-02")}`,
      { headers: { "cf-access-jwt-assertion": await makeJwt("me@example.com") }, redirect: "manual" },
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/interview?q=2026-12-02");
    expect(res.headers.get("set-cookie") ?? "").toContain("trial_token=");
  });

  it.each([
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example",
    "interview",
    "/.//evil.example",
    "/a/..//evil.example/x",
    "/..//evil.example",
    "/%2e//evil.example",
  ])(
    "next=%j 처럼 밖으로 나가는 주소는 버리고 / 로 보낸다",
    async (next) => {
      mockJwks();
      const res = await SELF.fetch(`https://example.com/admin?next=${encodeURIComponent(next)}`, {
        headers: { "cf-access-jwt-assertion": await makeJwt("me@example.com") },
        redirect: "manual",
      });
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
    },
  );

  it("인증에 실패하면 next 가 있어도 돌려보내지 않는다", async () => {
    const res = await SELF.fetch("https://example.com/admin?next=/interview", { redirect: "manual" });
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
