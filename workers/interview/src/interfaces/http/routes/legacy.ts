import { Hono, type Context } from "hono";
import type { AppEnv } from "../app";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 없앤 주소를 새 주소로 넘긴다(ADR-045 결정 1).
 *
 * `/today` 는 정적 페이지였다가 사라졌다. 자산에 없으니 요청이 워커까지 오고, 여기서
 * `/interview` 로 보낸다. 이미 나간 알림 링크(`/today?d=날짜`)는 그 날짜를 `?q=` 로 옮겨
 * 같은 날의 질문이 열리게 한다. 날짜 모양이 아닌 `d` 는 버린다(달력 검사는 API 가 한다).
 *
 * `/about-me` 는 `/` 로 합쳐졌다. 같은 이유로 자산에 없으니 여기서 `/` 로 보낸다.
 *
 * 302 인 이유: 301 은 브라우저가 오래 기억해서, 이 대응을 고치고 싶을 때 되돌릴 수 없다.
 */
const legacy = new Hono<AppEnv>();

legacy.get("/today", redirectToday);
legacy.get("/today/", redirectToday);
legacy.get("/about-me", (c) => c.redirect("/", 302));
legacy.get("/about-me/", (c) => c.redirect("/", 302));

function redirectToday(c: Context<AppEnv>) {
  const d = c.req.query("d");
  return c.redirect(d && DATE.test(d) ? `/interview?q=${d}` : "/interview", 302);
}

export default legacy;
