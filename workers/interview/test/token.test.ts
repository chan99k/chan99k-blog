import { Buffer } from "node:buffer";
import { describe, it, expect } from "vitest";
import { sign, verify } from "../src/infrastructure/crypto/token";

const SECRET = "test-signing-secret";

/**
 * scripts/mint-invite.mjs가 쓰는 인코딩(Node Buffer의 base64url)을 그대로 재현한다.
 * 워커 쪽은 btoa 기반 수동 구현이라 두 구현이 어긋나면 발급한 초대 링크가 전부
 * 검증에 실패한다 — 그 사고는 실제 발급 후에야 드러나므로 여기서 잡는다.
 */
async function signLikeMintScript(key: string, secret: string, ttlSec: number): Promise<string> {
  const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${b64url(new TextEncoder().encode(key))}.${exp}`;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload));
  return `${payload}.${b64url(new Uint8Array(sig))}`;
}

describe("token", () => {
  it("mint-invite.mjs가 만든 토큰을 워커가 받아들인다 (인코딩 상호운용)", async () => {
    const token = await signLikeMintScript("invite:abc-123", SECRET, 3600);
    expect(await verify(token, SECRET)).toBe("invite:abc-123");
  });

  it("두 구현이 같은 입력에 같은 토큰을 만든다", async () => {
    // exp가 초 단위라 같은 초 안에서 생성되면 완전히 일치해야 한다.
    const [a, b] = await Promise.all([
      sign("invite:abc-123", SECRET, 3600),
      signLikeMintScript("invite:abc-123", SECRET, 3600),
    ]);
    expect(a).toBe(b);
  });

  it("round-trips a valid key", async () => {
    const token = await sign("admin-123", SECRET);
    expect(await verify(token, SECRET)).toBe("admin-123");
  });

  it("rejects a token signed with a different secret (위조)", async () => {
    const token = await sign("admin-123", SECRET);
    expect(await verify(token, "wrong-secret")).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await sign("admin-123", SECRET);
    const [p, exp, sig] = token.split(".");
    const tampered = [p, exp, sig.slice(0, -2) + "xy"].join(".");
    expect(await verify(tampered, SECRET)).toBeNull();
  });

  it("rejects an expired token (만료)", async () => {
    const token = await sign("admin-123", SECRET, -1); // 이미 만료
    expect(await verify(token, SECRET)).toBeNull();
  });

  it("rejects malformed input", async () => {
    expect(await verify("garbage", SECRET)).toBeNull();
  });
});
