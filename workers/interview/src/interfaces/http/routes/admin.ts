import { Hono } from "hono";
import { authenticateOwner } from "../../../application/usecases/AuthenticateOwner";
import { sign } from "../../../infrastructure/crypto/token";
import { containerFor } from "../container";
import { sessionCookie } from "../cookie";
import type { Env } from "../../../types";

const OWNER_TOKEN_TTL_SEC = 86400;

/**
 * owner 진입. Cloudflare Access는 **이 경로에만** 걸린다.
 *
 * 도메인 전체나 Worker 전체에 걸면 랜딩 페이지까지 막혀 채용 담당자가 로그인 화면을 본다 —
 * 이 라우트가 따로 존재하는 이유가 바로 그 사고를 구조적으로 못 내게 하는 것이다.
 * 여기서 쿠키만 받아 `/`로 돌아가므로 owner도 방문자와 같은 화면을 쓴다.
 */
const admin = new Hono<{ Bindings: Env }>();

admin.get("/admin", async (c) => {
  const record = await authenticateOwner(
    containerFor(c.env),
    c.req.header("cf-access-jwt-assertion"),
    c.env.OWNER_EMAIL,
  );

  const token = await sign(record.key, c.env.TOKEN_SIGNING_SECRET, OWNER_TOKEN_TTL_SEC);
  c.header("Set-Cookie", sessionCookie(token, OWNER_TOKEN_TTL_SEC));
  return c.redirect("/", 302);
});

export default admin;
