import { Hono, type Context } from "hono";
import { routePath } from "hono/route";
import { AppError } from "../../errors";
import type { Container } from "./container";
import { logUnhandled, type Stage } from "./error-log";
import admin from "./routes/admin";
import chat from "./routes/chat";
import drill from "./routes/drill";
import interview from "./routes/interview";
import invite from "./routes/invite";
import legacy from "./routes/legacy";
import ops from "./routes/ops";
import posts from "./routes/posts";
import type { Env } from "../../types";

/**
 * 요청 컨텍스트에 실리는 것들. `container`를 여기 두는 이유가 이 파일의 존재 이유다 —
 * 라우트가 합성 루트(containerFor)를 직접 import하면 어댑터 선택이 라우트마다 박히고,
 * 런타임을 바꿀 수 없다. 어댑터를 고르는 일은 엔트리(index.ts / local)만 한다.
 */
export interface AppEnv {
  Bindings: Env;
  /**
   * stage 는 지금 어느 단계를 지나는가다. 처리되지 않은 오류의 로그에 싣는다(error-log.ts 의 Stage).
   * 미들웨어가 들어설 때와 next() 로 넘길 때 고친다
   */
  Variables: { key: string; container: Container; turnsRemaining: number | null; stage: Stage };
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
    c.set("stage", "setup");
    c.set("container", options.resolve(c.env));
    // 뒤의 미들웨어가 단계를 고치지 않으면 핸들러다
    c.set("stage", "handler");
    await next();
  });

  app.get("/health", (c) => c.json({ ok: true }));
  app.route("/", admin);
  app.route("/", drill);
  app.route("/", invite);
  app.route("/", chat);
  app.route("/", interview);
  app.route("/", legacy);
  // 로컬 전용(저작 어드민) - container.posts/postEvents가 없으면 404로 끝난다(routes/posts.ts)
  app.route("/", posts);
  // 운영 화면(C9K-434). 하위 앱의 `*` 미들웨어가 이 접두사 아래 모든 요청에 소유자 검사를 건다(routes/ops.ts)
  app.route("/api/admin/ops", ops);

  // 매칭되지 않은 /api/* 는 오타/미지 엔드포인트 — HTML 대신 404 JSON을 준다.
  app.all("/api/*", (c) => c.notFound());
  app.all("*", (c) => {
    c.set("stage", "fallback");
    return options.fallback(c);
  });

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
    logUnhandled(err, { method: c.req.method, route: routePath(c), stage: c.get("stage") ?? "setup" });
    return c.json({ error: "INTERNAL_ERROR", message: "서버 내부 오류" }, 500);
  });

  return app;
}

/**
 * 엔트리의 fetch 를 감싼다. Hono 는 Error 가 아닌 값(문자열, 객체)이 던져지면 onError 로 보내지
 * 않고 그대로 다시 던진다(hono-base 의 handleError, compose). 그러면 런타임이 그 값을 통째로
 * 찍는데, 값에 키나 주소가 들어 있으면 그대로 로그에 남는다. 여기서 받아 onError 와 같은 형식으로
 * 남기고 같은 500 을 준다. 라우트는 이미 알 수 없어서 route=other stage=entry 다.
 * Error 는 여기까지 오지 않는다(onError 가 먼저 받는다).
 */
export function guardThrownValues<A extends unknown[]>(
  fetch: (request: Request, ...rest: A) => Response | Promise<Response>,
): (request: Request, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    try {
      return await fetch(request, ...rest);
    } catch (thrown) {
      logUnhandled(thrown, { method: request.method, route: "", stage: "entry" });
      return Response.json({ error: "INTERNAL_ERROR", message: "서버 내부 오류" }, { status: 500 });
    }
  };
}
