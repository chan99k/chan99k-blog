import { Hono } from "hono";
import { answerTurn } from "../../../application/usecases/AnswerTurn";
import { startSession } from "../../../application/usecases/StartSession";
import { authMiddleware } from "../auth";
import { containerFor } from "../container";
import { rateLimitMiddleware } from "../rate-limit";
import { streamResponse } from "../sse";
import type { Env } from "../../../types";

const interview = new Hono<{ Bindings: Env; Variables: { key: string } }>();

interview.post("/api/interview/sessions", authMiddleware, async (c) => {
  const body = await c.req
    .json<{ postSlugs?: string[]; mode?: "standard" | "deep" }>()
    .catch(() => ({}) as { postSlugs?: string[]; mode?: "standard" | "deep" });

  const session = await startSession(
    containerFor(c.env),
    c.get("key"),
    new Date(),
    crypto.randomUUID(),
  );

  return c.json(
    {
      sessionId: session.sessionId,
      mode: body.mode ?? "standard",
      phase: session.phase,
      status: "active",
      createdAt: session.startedAt,
    },
    201,
  );
});

interview.post(
  "/api/interview/sessions/:id/messages",
  authMiddleware,
  rateLimitMiddleware,
  async (c) => {
    const body = await c.req.json<{ content?: string }>().catch(() => ({}) as { content?: string });

    const { stream, onComplete } = await answerTurn(containerFor(c.env), {
      key: c.get("key"),
      sessionId: c.req.param("id"),
      content: body.content,
      now: new Date(),
    });

    return streamResponse(stream, onComplete);
  },
);

export default interview;
