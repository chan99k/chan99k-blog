import { Hono } from "hono";
import { answerInterviewTurn } from "../../../application/usecases/AnswerInterviewTurn";
import { startSession } from "../../../application/usecases/StartSession";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { ownerOnly } from "../owner";
import { rateLimitMiddleware } from "../rate-limit";
import { streamResponse, withoutClosingTail } from "../sse";
import { parseJsonBody, requireContent } from "../body";
import { registerHistoryRoutes } from "./history";

/**
 * 면접(owner 전용, ADR-045 결정 1). 초대 링크로 받은 쿠키는 ownerOnly 에서 멈춘다.
 * 순서가 방어선이다: 인증 -> owner 확인 -> (턴만) 한도 -> 유스케이스.
 * 예전 경로(`/api/interview/*`)는 두지 않는다. app.ts 의 `/api/*` 404 가 받는다.
 */
const interview = new Hono<AppEnv>();

interview.use("/api/admin/interview/*", authMiddleware, ownerOnly);

/**
 * 면접 화면이 열릴 때 owner 쿠키가 살아 있는지 묻는다. 답을 다 쓴 뒤에야 401 을 보면
 * 로그인하러 가는 사이 쓴 글을 잃는다. 읽기만 하고 아무것도 쓰지 않는다.
 */
interview.get("/api/admin/interview/access", (c) => c.json({ owner: true }));

interview.post("/api/admin/interview/sessions", async (c) => {
  type Body = { questionId?: string; mode?: unknown };
  const body = await parseJsonBody<Body>(c.req);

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
  "/api/admin/interview/sessions/:id/messages",
  // owner 는 계량하지 않지만 떼지 않는다. 핸들러가 읽는 turnsRemaining 을 여기서 심고,
  // 모델 호출 앞에 한도 판정이 있다는 구조(ADR-024)를 경로마다 같게 둔다
  rateLimitMiddleware,
  async (c) => {
    const body = await parseJsonBody<{ content?: unknown }>(c.req);
    const content = requireContent(body.content);

    const { stream, onComplete } = await answerInterviewTurn(c.get("container"), {
      key: c.get("key"),
      sessionId: c.req.param("id"),
      content,
      now: new Date(),
      turnsRemaining: c.get("turnsRemaining"),
      onRecordFailure: (cause) => logRecordFailure(cause, c.get("key")),
    });

    const visible = withoutClosingTail(stream);
    return streamResponse(visible.stream, async (raw) => ({ ...(await onComplete(raw)) }), visible.raw);
  },
);

/**
 * 세션 기록을 남기지 못한 원인을 로그에 남긴다. 화면에는 `recorded: false` 만 가므로
 * 이 줄이 운영에서 원인을 볼 유일한 자리다. 대화 내용은 싣지 않는다. 오류 문구에 저장소
 * 키가 섞여 나올 수 있어 주체(이메일이 들어 있다)는 가리고 길이도 자른다.
 */
export function logRecordFailure(cause: unknown, key: string): void {
  const name = cause instanceof Error ? cause.name : typeof cause;
  const message = (cause instanceof Error ? cause.message : String(cause))
    .split(key)
    .join("<key>")
    .slice(0, 200);
  console.error(`[history] record failed name=${name} message=${message}`);
}

// 기록 다시 보기와 지우기. 위의 use 가 건 인증과 owner 확인을 같은 인스턴스에서 그대로 받는다
registerHistoryRoutes(interview);

export default interview;
