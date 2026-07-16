import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { getSession, putSession } from "../lib/kv";
import { stubStreamer, streamResponse } from "../lib/sse";
import { AppError, type Env, type SessionState } from "../types";

const interview = new Hono<{ Bindings: Env; Variables: { key: string } }>();

interview.post("/api/interview/sessions", authMiddleware, async (c) => {
  const body = await c.req.json<{ postSlugs?: string[]; mode?: "standard" | "deep" }>().catch(() => ({}) as { postSlugs?: string[]; mode?: "standard" | "deep" });
  const session: SessionState = {
    sessionId: crypto.randomUUID(),
    key: c.get("key"),
    phase: 1,
    turnCount: 0,
    messages: [],
    startedAt: new Date().toISOString(),
  };
  await putSession(c.env, session);
  return c.json(
    { sessionId: session.sessionId, mode: body.mode ?? "standard", phase: 1, status: "active", createdAt: session.startedAt },
    201,
  );
});

interview.post(
  "/api/interview/sessions/:id/messages",
  authMiddleware,
  rateLimitMiddleware,
  async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json<{ content?: string }>().catch(() => ({}) as { content?: string });
    if (!body.content) throw new AppError("VALIDATION_ERROR", 400, "content가 필요합니다");

    const session = await getSession(c.env, id);
    if (!session) throw new AppError("SESSION_NOT_FOUND", 404, "세션을 찾을 수 없습니다");

    session.messages.push({ role: "user", content: body.content });

    // 이번 슬라이스: stub streamer. 후속에서 claudeStreamer(c.env, prompt)로 교체.
    return streamResponse(stubStreamer(body.content), async (full) => {
      session.messages.push({ role: "assistant", content: full });
      session.turnCount += 1;
      await putSession(c.env, session);
    });
  },
);

export default interview;
