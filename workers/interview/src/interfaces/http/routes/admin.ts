import { Hono } from "hono";
import { authenticateOwner } from "../../../application/usecases/AuthenticateOwner";
import { sign } from "../../../infrastructure/crypto/token";
import type { AppEnv } from "../app";
import { ownerHintCookie, sessionCookie } from "../cookie";
import { safeReturnPath } from "../return-to";

const OWNER_TOKEN_TTL_SEC = 86400;

/**
 * owner 진입. Cloudflare Access는 **이 경로에만** 걸린다.
 *
 * 도메인 전체나 Worker 전체에 걸면 랜딩 페이지까지 막혀 채용 담당자가 로그인 화면을 본다 —
 * 이 라우트가 따로 존재하는 이유가 바로 그 사고를 구조적으로 못 내게 하는 것이다.
 * 여기서 쿠키만 받고, 원래 가려던 주소(`?next=`)로 돌아간다. 면접 화면(`/interview`)은
 * 정적 자산이라 워커를 거치지 않으므로, 쿠키가 없을 때 화면이 이 경로로 보내고 다시 받는다.
 * `next` 가 없거나 같은 오리진의 경로가 아니면 `/`로 간다(return-to.ts).
 */
const admin = new Hono<AppEnv>();

admin.get("/admin", async (c) => {
  const record = await authenticateOwner(
    c.get("container"),
    c.req.header("cf-access-jwt-assertion"),
    c.env.OWNER_EMAIL,
  );

  const token = await sign(record.key, c.env.TOKEN_SIGNING_SECRET, OWNER_TOKEN_TTL_SEC);
  c.header("Set-Cookie", sessionCookie(token, OWNER_TOKEN_TTL_SEC));
  // 화면이 소유자 메뉴를 보여 줄지 정하는 표시(cookie.ts). 권한은 위의 세션 쿠키만 준다
  c.header("Set-Cookie", ownerHintCookie(OWNER_TOKEN_TTL_SEC), { append: true });
  return c.redirect(safeReturnPath(c.req.query("next")), 302);
});

export default admin;
