import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { sign } from "../../src/infrastructure/crypto/token";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";
import { containerFor } from "../../src/interfaces/http/container";
import type { Drill } from "../../src/domain/drill/Drill";

const REVIEWER = "rev:whitespace";
const OWNER = "owner:whitespace";
const DATE = "2026-09-29";

let reviewerCookie: string;
let ownerCookie: string;

beforeAll(async () => {
  await env.KEYS.put(
    REVIEWER,
    JSON.stringify({
      role: "reviewer",
      key: REVIEWER,
      tier: "sonnet",
      company: "테스트회사",
      totalLimit: 15,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      issuedAt: new Date().toISOString(),
    }),
  );
  await env.KEYS.put(OWNER, JSON.stringify({ role: "owner", key: OWNER, tier: "sonnet" }));
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  reviewerCookie = `trial_token=${await sign(REVIEWER, env.TOKEN_SIGNING_SECRET)}`;
  ownerCookie = `trial_token=${await sign(OWNER, env.TOKEN_SIGNING_SECRET)}`;
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(async () => {
  const { keys } = await env.COUNTERS.list({ prefix: `turn:${REVIEWER}:` });
  await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
});

async function createReviewerSession(): Promise<string> {
  const res = await SELF.fetch("https://example.com/api/interview/sessions", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: reviewerCookie },
    body: JSON.stringify({ mode: "standard" }),
  });
  expect(res.status).toBe(201);
  return (await res.json() as { sessionId: string }).sessionId;
}

describe("whitespace-only content는 빈 content와 동일하게 거부된다", () => {
  it.each(["   ", "\n\t"])(
    "면접 경로: content=%j 는 400 VALIDATION_ERROR, 턴 소비는 환불된다",
    async (content) => {
      const id = await createReviewerSession();

      const res = await SELF.fetch(`https://example.com/api/interview/sessions/${id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: reviewerCookie },
        body: JSON.stringify({ content }),
      });

      expect(res.status).toBe(400);
      expect((await res.json() as { error: string }).error).toBe("VALIDATION_ERROR");
      expect(await containerFor(env).usage.read(REVIEWER)).toEqual({ total: 0 });
    },
  );

  it.each(["   ", "\n\t"])("드릴 경로: content=%j 는 400 VALIDATION_ERROR", async (content) => {
    await env.CORPUS.put("posts:a", "본문 a");
    await kvDrillStore(env.DRILLS).saveDrill({
      schemaVersion: 1,
      id: "01900000-0000-7000-8000-000000000001",
      keyId: OWNER,
      date: DATE,
      postSlug: "a",
      status: "pending",
      sessionId: null,
      openedAt: null,
      closedAt: null,
    } satisfies Drill);

    const enterRes = await SELF.fetch(`https://example.com/api/admin/drill/${DATE}`, {
      headers: { cookie: ownerCookie },
    });
    expect(enterRes.status).toBe(200);

    const res = await SELF.fetch(`https://example.com/api/admin/drill/${DATE}/turn`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ content }),
    });

    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toBe("VALIDATION_ERROR");
  });
});
