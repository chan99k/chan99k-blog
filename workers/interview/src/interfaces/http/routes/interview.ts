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
  type Body = { questionId?: string; mode?: "standard" | "deep" };
  const body = await c.req.json<Body>().catch(() => ({}) as Body);

  const session = await startSession(containerFor(c.env), {
    key: c.get("key"),
    now: new Date(),
    sessionId: crypto.randomUUID(),
    questionId: body.questionId,
  });

  return c.json(
    {
      sessionId: session.sessionId,
      mode: body.mode ?? "standard",
      phase: session.phase,
      status: "active",
      createdAt: session.startedAt,
      // 확정된 질문을 돌려준다 — 클라이언트가 보낸 id가 낡았을 수 있으므로
      // 화면에 깔 첫 이력은 서버가 준 이 값이어야 한다.
      messages: session.messages,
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
