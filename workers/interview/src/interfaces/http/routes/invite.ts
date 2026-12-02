import { Hono } from "hono";
import { verifyInvite } from "../../../application/usecases/VerifyInvite";
import { sign } from "../../../infrastructure/crypto/token";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { clearOwnerHintCookie, secondsUntil, sessionCookie } from "../cookie";
import { parseJsonBody } from "../body";

/** 쿠키·토큰이 초대보다 오래 살지 않게 하는 상한 */
const MAX_TOKEN_TTL_SEC = 21 * 86400;

const invite = new Hono<AppEnv>();

invite.post("/api/invite/verify", async (c) => {
  const body = await parseJsonBody<{ invite?: string }>(c.req);
  const now = new Date();

  if (typeof body.invite !== "string" || body.invite === "") {
    throw new AppError("VALIDATION_ERROR", 400, "초대 토큰이 필요합니다");
  }

  const container = c.get("container");

  const { record, firstVisit, turnsRemaining } = await verifyInvite(container, body.invite, now);

  // 쿠키 수명을 초대 만료에 맞춘다 — 링크가 죽은 뒤에도 쿠키로 계속 쓰는 구멍을 막는다.
  const ttl = secondsUntil(new Date(record.expiresAt), now, MAX_TOKEN_TTL_SEC);
  const token = await sign(record.key, c.env.TOKEN_SIGNING_SECRET, ttl);
  c.header("Set-Cookie", sessionCookie(token, ttl));
  // 세션 쿠키가 초대의 것으로 바뀐다. owner 표시가 남아 있으면 메뉴만 보이고 API 는 403 을 낸다
  c.header("Set-Cookie", clearOwnerHintCookie(), { append: true });

  return c.json({
    tier: record.tier,
    company: record.company,
    turnsRemaining,
    expiresAt: record.expiresAt,
    firstVisit,
  });
});

export default invite;
