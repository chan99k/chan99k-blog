import { fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { cloudflareAccessVerifier } from "../src/infrastructure/access/CloudflareAccessVerifier";

/**
 * 실제 RSA 키쌍으로 JWT를 서명해 검증한다 — 서명 검증을 목킹하면 이 테스트가 지켜야 할
 * 바로 그것(위조 토큰 거부)을 검증하지 못한다. owner는 무제한이므로 이 게이트가
 * 뚫리는 비용은 곧 월 예산 전액이다.
 */

const TEAM = "test-team.cloudflareaccess.com";
const AUD = "test-aud-tag";
const KID = "test-kid-1";
const OWNER = "me@example.com";

let keyPair: CryptoKeyPair;
let jwks: string;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlText(text: string): string {
  return b64url(new TextEncoder().encode(text));
}

async function makeJwt(
  claims: Record<string, unknown>,
  opts: { kid?: string; alg?: string; signWith?: CryptoKey } = {},
): Promise<string> {
  const header = b64urlText(JSON.stringify({ alg: opts.alg ?? "RS256", kid: opts.kid ?? KID }));
  const payload = b64urlText(JSON.stringify(claims));
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    opts.signWith ?? keyPair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

function validClaims(over: Record<string, unknown> = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    aud: [AUD],
    email: OWNER,
    iss: `https://${TEAM}`,
    exp: nowSec + 3600,
    nbf: nowSec - 10,
    ...over,
  };
}

/** 매 테스트가 새 verifier를 만들므로(캐시 비어 있음) 인터셉터도 매번 건다. */
function mockJwks() {
  fetchMock
    .get(`https://${TEAM}`)
    .intercept({ path: "/cdn-cgi/access/certs", method: "GET" })
    .reply(200, jwks, { headers: { "content-type": "application/json" } });
}

const verifier = () => cloudflareAccessVerifier(TEAM, AUD);

beforeAll(async () => {
  keyPair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;

  const pub = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as {
    kty: string;
    n: string;
    e: string;
  };
  jwks = JSON.stringify({ keys: [{ kid: KID, alg: "RS256", kty: pub.kty, n: pub.n, e: pub.e }] });

  fetchMock.activate();
  fetchMock.disableNetConnect();
});

describe("cloudflareAccessVerifier", () => {
  it("올바르게 서명된 토큰에서 이메일을 꺼낸다", async () => {
    mockJwks();
    expect(await verifier().verify(await makeJwt(validClaims()))).toEqual({ email: OWNER });
  });

  it("다른 키로 서명한 토큰을 거부한다 (위조)", async () => {
    mockJwks();
    const attacker = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;

    const forged = await makeJwt(validClaims(), { signWith: attacker.privateKey });
    expect(await verifier().verify(forged)).toBeNull();
  });

  it("페이로드가 변조된 토큰을 거부한다", async () => {
    mockJwks();
    const token = await makeJwt(validClaims());
    const [h, , s] = token.split(".");
    const swapped = [h, b64urlText(JSON.stringify(validClaims({ email: "attacker@evil.com" }))), s];
    expect(await verifier().verify(swapped.join("."))).toBeNull();
  });

  it("만료된 토큰을 거부한다", async () => {
    mockJwks();
    const nowSec = Math.floor(Date.now() / 1000);
    expect(await verifier().verify(await makeJwt(validClaims({ exp: nowSec - 1 })))).toBeNull();
  });

  it("aud가 다른 토큰을 거부한다 (다른 Access 앱의 토큰 재사용)", async () => {
    mockJwks();
    expect(await verifier().verify(await makeJwt(validClaims({ aud: ["other-app"] })))).toBeNull();
  });

  it("iss가 다른 토큰을 거부한다", async () => {
    mockJwks();
    const wrong = validClaims({ iss: "https://attacker.cloudflareaccess.com" });
    expect(await verifier().verify(await makeJwt(wrong))).toBeNull();
  });

  it("alg=none 헤더를 거부한다 (알고리즘 혼동)", async () => {
    mockJwks();
    const header = b64urlText(JSON.stringify({ alg: "none", kid: KID }));
    const payload = b64urlText(JSON.stringify(validClaims()));
    expect(await verifier().verify(`${header}.${payload}.`)).toBeNull();
  });

  it("모르는 kid를 거부한다", async () => {
    mockJwks();
    expect(await verifier().verify(await makeJwt(validClaims(), { kid: "unknown" }))).toBeNull();
  });

  it("형식이 깨진 입력을 거부한다", async () => {
    expect(await verifier().verify("garbage")).toBeNull();
  });
});
