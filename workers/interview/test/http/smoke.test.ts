import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("scaffold", () => {
  it("responds to /health", async () => {
    const res = await SELF.fetch("https://example.com/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("serves the static index for /", async () => {
    // 자산 우선 라우팅 — 실제로는 워커를 타지 않고 정적 산출물이 나간다.
    const res = await SELF.fetch("https://example.com/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("fixture-index");
  });

  it("serves the 404 page for unmatched non-API paths", async () => {
    // 자산에 매칭되지 않은 경로는 워커로 넘어오고, catch-all이 ASSETS로 위임해
    // not_found_handling="404-page"가 404.html을 404 상태로 돌려준다.
    const res = await SELF.fetch("https://example.com/nope");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("fixture-404");
  });

  it("returns 404 for unmatched /api/* paths without falling back to the 404 page", async () => {
    // 미지의 API 경로는 정적 HTML로 위임하지 않는다 — API 클라이언트가 HTML을
    // 파싱하려다 엉뚱한 에러를 내는 걸 막는다.
    const res = await SELF.fetch("https://example.com/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("fixture-404");
  });
});

describe("없앤 주소 넘기기", () => {
  const get = (path: string) => SELF.fetch(`https://example.com${path}`, { redirect: "manual" });

  it("/today 는 /interview 로 넘어간다", async () => {
    for (const path of ["/today", "/today/"]) {
      const res = await get(path);
      expect(res.status, path).toBe(302);
      expect(res.headers.get("location"), path).toBe("/interview");
    }
  });

  it("이미 나간 알림 링크(/today?d=날짜)는 그 날짜의 질문으로 넘어간다", async () => {
    const res = await get("/today?d=2026-11-28");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/interview?q=2026-11-28");
  });

  it("/about-me 는 / 로 넘어간다", async () => {
    for (const path of ["/about-me", "/about-me/", "/about-me?x=1"]) {
      const res = await get(path);
      expect(res.status, path).toBe(302);
      expect(res.headers.get("location"), path).toBe("/");
    }
  });

  it("날짜 모양이 아닌 d 는 버린다", async () => {
    for (const d of ["//evil.example", "2026-1-1", "x&next=1"]) {
      const res = await get(`/today?d=${encodeURIComponent(d)}`);
      expect(res.headers.get("location"), d).toBe("/interview");
    }
  });
});
