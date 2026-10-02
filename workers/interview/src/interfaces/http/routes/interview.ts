import { Hono } from "hono";
import { answerTurn } from "../../../application/usecases/AnswerTurn";
import { startSession } from "../../../application/usecases/StartSession";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { rateLimitMiddleware } from "../rate-limit";
import { streamResponse } from "../sse";

const interview = new Hono<AppEnv>();

interview.post("/api/interview/sessions", authMiddleware, async (c) => {
  type Body = { questionId?: string; mode?: unknown };
  const body = await c.req.json<Body>().catch(() => ({}) as Body);

  if (body.mode !== undefined && body.mode !== "standard" && body.mode !== "deep") {
    throw new AppError("VALIDATION_ERROR", 400, "mode가 올바르지 않습니다");
  }

  const result = await startSession(c.get("container"), {
    key: c.get("key"),
    now: new Date(),
    sessionId: crypto.randomUUID(),
    questionId: body.questionId,
    mode: body.mode as "standard" | "deep" | undefined,
  });

  return c.json(
    {
      sessionId: result.session.sessionId,
      mode: result.mode,
      phase: result.session.phase,
      status: "active",
      createdAt: result.session.startedAt,
      // 확정된 질문을 돌려준다 — 클라이언트가 보낸 id가 낡았을 수 있으므로
      // 화면에 깔 첫 이력은 서버가 준 이 값이어야 한다.
      messages: result.session.messages,
    },
    201,
  );
});

interview.post(
  "/api/interview/sessions/:id/messages",
  authMiddleware,
  rateLimitMiddleware,
  async (c) => {
    const body = await c.req.json<{ content?: unknown }>().catch(() => ({}) as { content?: unknown });

    if (typeof body.content !== "string") {
      throw new AppError("VALIDATION_ERROR", 400, "content는 문자열이어야 합니다");
    }

    const { stream, onComplete } = await answerTurn(c.get("container"), {
      key: c.get("key"),
      sessionId: c.req.param("id"),
      content: body.content,
      now: new Date(),
    });

    return streamResponse(stream, onComplete);
  },
);

export default interview;
