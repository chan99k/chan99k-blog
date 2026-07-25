import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("scaffold", () => {
  it("responds to /health", async () => {
    const res = await SELF.fetch("https://example.com/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("delegates unknown non-API paths to SPA (Task 5)", async () => {
    // Task 5에서 추가된 catch-all 라우트가 워커가 처리하지 않는 경로를
    // 정적 SPA(index.html 폴백)로 위임한다. onError/AppError 검증은
    // 실제 라우트(interview.test.ts 등)에서 다룬다.
    const res = await SELF.fetch("https://example.com/nope");
    expect(res.status).toBe(200); // SPA fallback
  });

  it("returns 404 for unmatched /api/* paths (not SPA)", async () => {
    // 미지의 API 경로는 SPA HTML(200)로 위임하지 않고 404를 준다.
    const res = await SELF.fetch("https://example.com/api/does-not-exist");
    expect(res.status).toBe(404);
  });
});
