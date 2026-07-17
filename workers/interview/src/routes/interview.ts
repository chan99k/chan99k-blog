import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { getSession, putSession } from "../lib/kv";
import { streamResponse } from "../lib/sse";
import { claudeStreamer } from "../lib/claude";
import { getPersona, getPublishedPosts } from "../lib/corpus";
import { buildSystemPrompt, estimateTokens, wrapAnswer } from "../lib/prompt";
import { checkBudget, addCost } from "../lib/budget";
import { AppError, type Env, type SessionState } from "../types";

const TOKEN_LIMIT = 4000; // ADR-024 계층1: 턴당 입력 토큰 상한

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

    // 계층1: 사용자 입력 토큰 폭탄 방지
    if (estimateTokens(body.content) > TOKEN_LIMIT) {
      throw new AppError("TOKEN_LIMIT", 400, "입력이 턴당 토큰 상한을 초과했습니다");
    }
    // 계층4: 전역 월 예산 — 호출 전 차단
    await checkBudget(c.env);

    const session = await getSession(c.env, id);
    if (!session) throw new AppError("SESSION_NOT_FOUND", 404, "세션을 찾을 수 없습니다");
    if (session.key !== c.get("key")) {
      throw new AppError("SESSION_FORBIDDEN", 403, "다른 키로 생성한 세션에 접근할 수 없습니다");
    }

    const persona = await getPersona(c.env);
    const posts = await getPublishedPosts(c.env);
    const system = buildSystemPrompt(persona, posts);

    session.messages.push({ role: "user", content: body.content });
    // Claude로 보낼 때만 사용자 답변을 델리미터로 래핑(세션 저장본은 원문 유지)
    const apiMessages = session.messages.map((m) =>
      m.role === "user" ? { role: "user" as const, content: wrapAnswer(m.content) } : m,
    );

    const source = await claudeStreamer(c.env, { system, messages: apiMessages });
    return streamResponse(source, async (full) => {
      session.messages.push({ role: "assistant", content: full });
      session.turnCount += 1;
      await putSession(c.env, session);
      await addCost(c.env); // 계층4 사후 누적
    });
  },
);

export default interview;
