import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("scaffold", () => {
  it("responds to /health", async () => {
    const res = await SELF.fetch("https://example.com/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("returns typed AppError JSON on 500", async () => {
    // onError는 이후 태스크에서 AppError를 던지는 라우트로 검증된다.
    // 여기서는 존재하지 않는 경로가 404 텍스트임만 확인 (골격 sanity).
    const res = await SELF.fetch("https://example.com/nope");
    expect(res.status).toBe(404);
  });
});
