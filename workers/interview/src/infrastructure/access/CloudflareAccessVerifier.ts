import type { AccessVerifier } from "../../application/ports";

/**
 * Cloudflare Access가 발급한 JWT(`Cf-Access-Jwt-Assertion`)를 검증한다.
 *
 * 검증 항목: RS256 서명(팀 도메인의 JWKS 공개키), aud(애플리케이션), exp/nbf, iss.
 * 하나라도 어긋나면 null — 호출부는 그걸 "owner 아님"으로만 해석한다.
 */

interface Jwk {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function b64urlToJson<T>(s: string): T | null {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlToBytes(s))) as T;
  } catch {
    return null;
  }
}

export function cloudflareAccessVerifier(teamDomain: string, audience: string): AccessVerifier {
  // 공개키는 워커 인스턴스 수명 동안만 캐시한다. 키 회전 시 새 인스턴스가 다시 받아온다.
  let cached: Promise<Jwk[]> | null = null;

  async function keys(): Promise<Jwk[]> {
    cached ??= fetch(`https://${teamDomain}/cdn-cgi/access/certs`)
      .then((res) => (res.ok ? res.json<{ keys?: Jwk[] }>() : Promise.reject(new Error("jwks"))))
      .then((body) => body.keys ?? [])
      .catch(() => {
        cached = null; // 실패는 캐시하지 않는다 — 다음 요청에서 다시 시도
        return [];
      });
    return cached;
  }

  return {
    verify: async (jwt) => {
      const parts = jwt.split(".");
      if (parts.length !== 3) return null;
      const [rawHeader, rawPayload, rawSignature] = parts;

      const header = b64urlToJson<{ alg?: string; kid?: string }>(rawHeader);
      if (header?.alg !== "RS256" || !header.kid) return null;

      const jwk = (await keys()).find((k) => k.kid === header.kid);
      if (!jwk) return null;

      const publicKey = await crypto.subtle.importKey(
        "jwk",
        { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const ok = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        publicKey,
        b64urlToBytes(rawSignature),
        new TextEncoder().encode(`${rawHeader}.${rawPayload}`),
      );
      if (!ok) return null;

      const claims = b64urlToJson<{
        aud?: string | string[];
        email?: string;
        exp?: number;
        nbf?: number;
        iss?: string;
      }>(rawPayload);
      if (!claims?.email) return null;

      const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!aud.includes(audience)) return null;
      if (claims.iss !== `https://${teamDomain}`) return null;

      const nowSec = Math.floor(Date.now() / 1000);
      if (typeof claims.exp !== "number" || claims.exp <= nowSec) return null;
      if (typeof claims.nbf === "number" && claims.nbf > nowSec) return null;

      return { email: claims.email };
    },
  };
}
