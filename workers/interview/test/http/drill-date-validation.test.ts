import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { sign } from "../../src/infrastructure/crypto/token";

const OWNER = "owner:me@example.com";
const BASE = "https://example.com/api/admin/drill";

let ownerCookie: string;

beforeAll(async () => {
  await env.KEYS.put(OWNER, JSON.stringify({ role: "owner", key: OWNER, tier: "sonnet" }));
  ownerCookie = `trial_token=${await sign(OWNER, env.TOKEN_SIGNING_SECRET)}`;
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

const get = (path: string) => SELF.fetch(`${BASE}${path}`, { headers: { cookie: ownerCookie } });

const post = (path: string, body: unknown = {}) =>
  SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie },
    body: JSON.stringify(body),
  });

describe("GET /api/admin/drill/:date - 달력상 존재하지 않는 날짜", () => {
  it("월이 범위를 벗어나면 400", async () => {
    const res = await get("/2026-13-01");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("2월 30일은 400", async () => {
    expect((await get("/2026-02-30")).status).toBe(400);
  });

  it("평년의 2월 29일은 400 (2026년은 윤년이 아니다)", async () => {
    expect((await get("/2026-02-29")).status).toBe(400);
  });

  it("윤년의 2월 29일은 달력상 유효 - 드릴이 없으면 404 (400이 아님)", async () => {
    const res = await get("/2028-02-29");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("DRILL_NOT_FOUND");
  });
});

describe("POST /api/admin/drill/:date/turn - 달력상 존재하지 않는 날짜", () => {
  it("월이 범위를 벗어나면 400, 유스케이스(모델 호출)에 닿지 않는다", async () => {
    const res = await post("/2026-13-01/turn", { content: "x" });
    expect(res.status).toBe(400);
  });

  it("2월 30일은 400, 유스케이스(모델 호출)에 닿지 않는다", async () => {
    const res = await post("/2026-02-30/turn", { content: "x" });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/admin/drill/export - 달 범위 밖", () => {
  it("월이 13 이상이면 400", async () => {
    expect((await get("/export?month=202613")).status).toBe(400);
  });

  it("월이 00이면 400", async () => {
    expect((await get("/export?month=202600")).status).toBe(400);
  });
});
