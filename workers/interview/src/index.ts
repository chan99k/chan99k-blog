import { Hono } from "hono";
import { AppError, type Env } from "./types";
import trial from "./routes/trial";
import interview from "./routes/interview";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));
app.route("/", trial);
app.route("/", interview);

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
