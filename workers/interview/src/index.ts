import { Hono } from "hono";
import { AppError } from "./errors";
import admin from "./interfaces/http/routes/admin";
import interview from "./interfaces/http/routes/interview";
import invite from "./interfaces/http/routes/invite";
import type { Env } from "./types";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));
app.route("/", admin);
app.route("/", invite);
app.route("/", interview);

// 매칭되지 않은 /api/* 는 오타/미지 엔드포인트 — HTML 대신 404 JSON을 준다.
app.all("/api/*", (c) => c.notFound());
// 그 외 요청은 정적 자산으로 위임. 자산 우선이 기본이라 여기 도달하는 건 이미
// 자산에 매칭되지 않은 경로뿐이고, ASSETS.fetch가 not_found_handling에 따라
// out/404.html을 404로 돌려준다.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json(
      { error: err.code, message: err.message, details: err.details },
      err.status as never,
    );
  }
  return c.json({ error: "INTERNAL_ERROR", message: "서버 내부 오류" }, 500);
});

export default app;
