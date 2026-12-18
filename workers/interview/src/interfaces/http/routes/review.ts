import type { Hono } from "hono";
import { classifySession } from "../../../application/usecases/ClassifySession";
import { decideCandidate } from "../../../application/usecases/DecideCandidate";
import { listExpressions } from "../../../application/usecases/ListExpressions";
import { listReview } from "../../../application/usecases/ListReview";
import { promoteExpressionToFaq } from "../../../application/usecases/PromoteExpressionToFaq";
import { unapproveExpression } from "../../../application/usecases/UnapproveExpression";
import type { Decision } from "../../../domain/interview/Candidate";
import { AppError, ClassifierUnreadableError } from "../../../errors";
import type { AppEnv } from "../app";
import type { Container } from "../container";
import type { ExpressionStore, FaqDraftStore } from "../../../application/ports";
import { parseJsonBody } from "../body";
import { logClassified, logClassifierUnreadable, logReviewSkipped } from "../record-log";

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// 후보 id 는 서버가 c1, c2, c3 으로 만든다. 그 모양이 아니면 저장소를 읽지 않는다
const CANDIDATE_ID = /^c[1-9][0-9]?$/;

function validSessionId(raw: string): string {
  if (!SESSION_ID.test(raw)) throw new AppError("VALIDATION_ERROR", 400, "세션 id가 올바르지 않습니다");
  return raw;
}

function validCandidateId(raw: string): string {
  if (!CANDIDATE_ID.test(raw)) throw new AppError("VALIDATION_ERROR", 400, "후보 id가 올바르지 않습니다");
  return raw;
}

/**
 * 표현 파일 저장소. 로컬 서버만 채운다(container.ts).
 * posts.ts 의 requirePostsCapability 와 같은 뜻이다. 비면 null 이고 라우트가 404 로 끝낸다.
 * 인증(authMiddleware, ownerOnly)은 이미 지난 뒤다
 */
function expressionDeps(container: Container): { keys: Container["keys"]; expressions: ExpressionStore } | null {
  const { keys, expressions } = container;
  return expressions ? { keys, expressions } : null;
}

/** 표현을 FAQ 로 올리는 데 드는 두 파일 저장소. 둘 다 로컬 서버만 채우고, 하나라도 비면 null 이다 */
function faqDraftDeps(
  container: Container,
): { keys: Container["keys"]; expressions: ExpressionStore; faqDrafts: FaqDraftStore } | null {
  const { keys, expressions, faqDrafts } = container;
  return expressions && faqDrafts ? { keys, expressions, faqDrafts } : null;
}

/** 형식만 본다. 고친 글의 길이와 공백 금지는 domain(decide)이 본다 */
function decisionOf(body: { decision?: unknown; text?: unknown }): Decision {
  if (body.decision === "discard") return { kind: "discard" };
  if (body.decision === "approve") {
    if (body.text === undefined) return { kind: "approve" };
    if (typeof body.text === "string") return { kind: "approve", text: body.text };
  }
  throw new AppError("VALIDATION_ERROR", 400, "decision은 approve 또는 discard 이고 text는 문자열이어야 합니다");
}

/**
 * 승인 화면 (owner 전용, `/interview/review`, 조각 7b). 표현 후보의 목록, 뽑기, 승인과 버림.
 *
 * registerHistoryRoutes 와 같은 이유로 미들웨어를 직접 걸지 않는다. routes/interview.ts 가
 * `/api/admin/interview/*` 에 authMiddleware 와 ownerOnly 를 건 같은 인스턴스를 받아 경로만 더한다.
 * 그래서 여기 경로는 반드시 `/api/admin/interview/` 로 시작한다. 초대 링크의 쿠키는 ownerOnly 에서 403 이다.
 *
 * 뽑기만 모델을 부른다. owner 전용이라 턴을 계량하지 않는다(ADR-036). 모델 호출의 상한인 예산은 유스케이스가 본다.
 */
export function registerReviewRoutes(interview: Hono<AppEnv>): void {
  interview.get("/api/admin/interview/review", async (c) => {
    const { pending, unclassified, skipped } = await listReview(c.get("container"), { keyId: c.get("key") });
    logReviewSkipped(skipped);
    return c.json({ pending, unclassified });
  });

  interview.post("/api/admin/interview/review/sessions/:sessionId/classify", async (c) => {
    const sessionId = validSessionId(c.req.param("sessionId"));
    const result = await classifySession(c.get("container"), {
      keyId: c.get("key"),
      sessionId,
      now: new Date(),
    }).catch((e: unknown) => {
      // 502 는 AppError 라 onError 가 로그 없이 응답만 만든다. 모델에 돈을 쓰고 읽지 못한 일이라 흔적을 남긴다
      if (e instanceof ClassifierUnreadableError) logClassifierUnreadable(e.reason);
      throw e;
    });
    logClassified(sessionId, result);
    return c.json(
      {
        candidates: result.candidates,
        truncated: result.truncated,
        dropped: result.dropped,
        consideredTurns: result.consideredTurns,
      },
      201,
    );
  });

  interview.post("/api/admin/interview/review/sessions/:sessionId/candidates/:candidateId", async (c) => {
    const sessionId = validSessionId(c.req.param("sessionId"));
    const candidateId = validCandidateId(c.req.param("candidateId"));
    const decision = decisionOf(await parseJsonBody<{ decision?: unknown; text?: unknown }>(c.req));
    const candidate = await decideCandidate(c.get("container"), {
      keyId: c.get("key"),
      sessionId,
      candidateId,
      decision,
      now: new Date(),
    });
    return c.json({ candidate });
  });

  // 승인한 표현(C9K-467). 표현 파일은 git 에 있어 로컬 서버에서만 열린다. 워커에서는 404 다
  interview.get("/api/admin/interview/review/expressions", async (c) => {
    const deps = expressionDeps(c.get("container"));
    if (!deps) return c.notFound();
    const expressions = await listExpressions(deps, { keyId: c.get("key") });
    return c.json({ expressions });
  });

  interview.post("/api/admin/interview/review/expressions/:sessionId/:candidateId/unapprove", async (c) => {
    const deps = expressionDeps(c.get("container"));
    if (!deps) return c.notFound();
    const sessionId = validSessionId(c.req.param("sessionId"));
    const candidateId = validCandidateId(c.req.param("candidateId"));
    const expression = await unapproveExpression(deps, {
      keyId: c.get("key"),
      sessionId,
      candidateId,
    });
    return c.json({ expression });
  });

  // 승인한 표현을 FAQ 로 올리기(C9K-436). 새 FAQ 파일을 draft 로 만든다. 표현 경로와 같이 워커에서는 404 다
  interview.post("/api/admin/interview/review/expressions/:sessionId/:candidateId/faq", async (c) => {
    const deps = faqDraftDeps(c.get("container"));
    if (!deps) return c.notFound();
    const sessionId = validSessionId(c.req.param("sessionId"));
    const candidateId = validCandidateId(c.req.param("candidateId"));
    const body = await parseJsonBody<{ slug?: unknown; question?: unknown }>(c.req);
    if (typeof body.slug !== "string" || typeof body.question !== "string") {
      throw new AppError("VALIDATION_ERROR", 400, "slug 와 question 은 문자열이어야 합니다");
    }
    const created = await promoteExpressionToFaq(deps, {
      keyId: c.get("key"),
      sessionId,
      candidateId,
      slug: body.slug,
      question: body.question,
      now: new Date(),
    });
    return c.json(created, 201);
  });
}
