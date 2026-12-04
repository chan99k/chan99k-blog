import { Hono, type MiddlewareHandler } from "hono";
import { eraseInviteRecords, removeInvite } from "../../../application/usecases/EraseInviteRecords";
import { readOpsSummary } from "../../../application/usecases/ReadOpsSummary";
import { isInviteKeyId } from "../../../domain/chat/OpsReport";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { ownerOnly } from "../owner";

/**
 * 운영 화면의 API(조각 8, C9K-434). app.ts 가 `/api/admin/ops` 에 붙인다.
 *
 * 소유자 검사는 이 하위 앱의 `*` 미들웨어 한 줄이 맡는다. 하위 앱에 들어온 요청은 메서드(GET, DELETE, HEAD,
 * OPTIONS 무엇이든)와 경로(없는 하위 경로, 끝 빗금 포함)에 상관없이 먼저 authMiddleware(쿠키 서명)와 ownerOnly
 * (KEYS 레코드의 role)를 지난다. 초대 링크의 쿠키는 서명이 맞아도 ownerOnly 에서 403 이다.
 * CORS 헤더는 내지 않는다. 쿠키는 SameSite=Strict 이고 지우기는 DELETE 라서 다른 사이트의 폼이나 단순 요청으로는
 * 보낼 수 없다(사전 요청에 허락이 나가지 않는다).
 * 응답은 캐시하지 않는다(no-store). 회사 이름과 답하지 못한 질문의 문장이 실린다.
 */
const ops = new Hono<AppEnv>();

const noStore: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
};

/** 로컬 연습 런타임은 ops 포트를 채우지 않는다(container.ts). 소유자 검사 뒤에 둔다 */
const requireOps: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("container").ops) return c.notFound();
  await next();
};

ops.use("*", noStore, authMiddleware, ownerOnly, requireOps);

/** 경로의 초대 링크 id. 형식만 본다(`invite:` 접두사). owner 키는 여기서 400 이다 */
function keyIdParam(raw: string | undefined): string {
  if (typeof raw !== "string" || !isInviteKeyId(raw)) {
    throw new AppError("VALIDATION_ERROR", 400, "초대 링크 id 형식이 올바르지 않습니다");
  }
  return raw;
}

ops.get("/summary", async (c) => {
  const container = c.get("container");
  const ports = container.ops!;
  const summary = await readOpsSummary(
    {
      budget: container.budget,
      usage: container.usage,
      invites: ports.invites,
      chatRecords: ports.chatRecords,
      gate: ports.gate,
      chatSpend: ports.chatSpend,
    },
    new Date(),
  );
  return c.json(summary);
});

/** 이용 기록 지우기. 링크를 먼저 회수하고 방문 기록(초대 레코드)은 남긴다 */
ops.delete("/invites/:keyId/records", async (c) => {
  const container = c.get("container");
  const ports = container.ops!;
  const result = await eraseInviteRecords(
    {
      keys: container.keys,
      chatRecords: ports.chatRecords,
      usageAdmin: ports.usageAdmin,
      gate: ports.gate,
      closure: container.inviteClosure?.marks,
    },
    { keyId: keyIdParam(c.req.param("keyId")) },
  );
  return c.json(result);
});

/** 삭제 요청(처리방침 6번). 이용 기록에 더해 초대 레코드까지 지운다 */
ops.delete("/invites/:keyId", async (c) => {
  const container = c.get("container");
  const ports = container.ops!;
  const result = await removeInvite(
    {
      keys: container.keys,
      invites: ports.invites,
      chatRecords: ports.chatRecords,
      usageAdmin: ports.usageAdmin,
      gate: ports.gate,
      closure: container.inviteClosure?.marks,
    },
    { keyId: keyIdParam(c.req.param("keyId")) },
  );
  return c.json(result);
});

export default ops;
