import { Hono, type Context } from "hono";
import { routePath } from "hono/route";
import { AppError } from "../../errors";
import type { Container } from "./container";
import { logUnhandled } from "./error-log";
import admin from "./routes/admin";
import drill from "./routes/drill";
import interview from "./routes/interview";
import invite from "./routes/invite";
import legacy from "./routes/legacy";
import posts from "./routes/posts";
import type { Env } from "../../types";

/**
 * 요청 컨텍스트에 실리는 것들. `container`를 여기 두는 이유가 이 파일의 존재 이유다 —
 * 라우트가 합성 루트(containerFor)를 직접 import하면 어댑터 선택이 라우트마다 박히고,
 * 런타임을 바꿀 수 없다. 어댑터를 고르는 일은 엔트리(index.ts / local)만 한다.
 */
export interface AppEnv {
  Bindings: Env;
  Variables: { key: string; container: Container; turnsRemaining: number | null };
}

export interface AppOptions {
  /** 바인딩 → 어댑터 묶음. 요청마다 불린다 */
  resolve(env: Env): Container;
  /**
   * `/api/*`에 매칭되지 않은 요청의 처리.
   * 워커는 정적 자산(ASSETS)으로 위임하고, 로컬 런타임은 Next dev로 프록시한다.
   */
  fallback(c: Context<AppEnv>): Response | Promise<Response>;
}

export function createApp(options: AppOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("container", options.resolve(c.env));
    await next();
  });

  app.get("/health", (c) => c.json({ ok: true }));
  app.route("/", admin);
  app.route("/", drill);
  app.route("/", invite);
  app.route("/", interview);
  app.route("/", legacy);
  // 로컬 전용(저작 어드민) - container.posts/postEvents가 없으면 404로 끝난다(routes/posts.ts)
  app.route("/", posts);

  // 매칭되지 않은 /api/* 는 오타/미지 엔드포인트 — HTML 대신 404 JSON을 준다.
  app.all("/api/*", (c) => c.notFound());
  app.all("*", (c) => options.fallback(c));

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json(
        { error: err.code, message: err.message, details: err.details },
        err.status as never,
      );
    }
    // 예상 밖 오류는 반드시 로그에 남긴다. 상태코드만 남기면 프로덕션에서 원인을
    // 알 수 없다(ADR-038 에서 하루를 잃은 실패 모드가 정확히 이것이다).
    // 다만 오류를 통째로 찍지 않는다. KV 오류의 문구에 키가 들어 있으면 키의 주체
    // (owner:{이메일})가 로그에 남는다. 종류와 라우트의 모양만 남긴다(error-log.ts).
    // 클라이언트 응답에는 싣지 않는다(리뷰어에게 내부 사정 노출 금지).
    // routePath(c) 는 오류가 난 핸들러나 미들웨어가 등록된 경로의 모양이다(`/history/:sessionId`).
    // 요청의 실제 경로가 아니라서 세션 id 가 들어 있지 않다. error-log.ts 의 정규식은 실제 경로도
    // 통과시키므로 이것이 안전성의 근거다. c.req.routePath 는 hono 4.12 에서 deprecated 다
    logUnhandled(err, { method: c.req.method, route: routePath(c) });
    return c.json({ error: "INTERNAL_ERROR", message: "서버 내부 오류" }, 500);
  });

  return app;
}
