import { Hono } from "hono";
import { AppError, type Env } from "./types";
import trial from "./routes/trial";
import interview from "./routes/interview";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));
app.route("/", trial);
app.route("/", interview);

// API가 아닌 요청은 정적 SPA(web/dist)로 위임. run_worker_first=true이므로 워커가 먼저 실행됨.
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
