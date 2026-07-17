import { env, SELF } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { sign } from "../src/lib/token";

let cookie: string;

beforeAll(async () => {
  await env.KEYS.put(
    "admin-1",
    JSON.stringify({ key: "admin-1", tier: "sonnet", dailyLimit: 20, monthlyLimit: 150 }),
  );
  cookie = `trial_token=${await sign("admin-1", env.TOKEN_SIGNING_SECRET)}`;
});

async function createSession(): Promise<string> {
  const res = await SELF.fetch("https://example.com/api/interview/sessions", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ mode: "standard" }),
  });
  expect(res.status).toBe(201);
  return (await res.json() as { sessionId: string }).sessionId;
}

describe("interview routes", () => {
  it("creates a session for an authed key", async () => {
    const id = await createSession();
    expect(id).toBeTruthy();
  });

  it("rejects session creation without a cookie", async () => {
    const res = await SELF.fetch("https://example.com/api/interview/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "standard" }),
    });
    expect(res.status).toBe(401);
  });

  it("streams a stub SSE reply and updates the session", async () => {
    const id = await createSession();
    const res = await SELF.fetch(`https://example.com/api/interview/sessions/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "hello there" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    expect(text).toContain('"type":"finish"');
    // 세션 turnCount 갱신 확인
    const sess = await env.SESSIONS.get<{ turnCount: number }>(`sess:${id}`, "json");
    expect(sess?.turnCount).toBe(1);
  });

  it("rejects an empty-content message with 400", async () => {
    const id = await createSession();
    const res = await SELF.fetch(`https://example.com/api/interview/sessions/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("returns 404 for messages to an unknown session", async () => {
    const res = await SELF.fetch("https://example.com/api/interview/sessions/nope/messages", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "hi" }),
    });
    expect(res.status).toBe(404);
  });
});
