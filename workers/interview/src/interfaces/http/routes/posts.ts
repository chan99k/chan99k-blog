import { Hono, type MiddlewareHandler } from "hono";
import { listPosts } from "../../../application/usecases/ListPosts";
import { readPost } from "../../../application/usecases/ReadPost";
import { savePostDraft } from "../../../application/usecases/SavePostDraft";
import { transitionPost, type TransitionCommand } from "../../../application/usecases/TransitionPost";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { ownerOnly } from "../owner";
import { parseJsonBody } from "../body";

/**
 * 저작 어드민(로컬 전용). container.posts/postEvents는 워커 컨테이너(containerFor)가
 * 채우지 않으므로, 이 라우트가 `app.route`로 워커에도 같이 물려도 거기서는 전부 404다 -
 * "로컬에만 연다"는 약속을 라우팅이 아니라 container.ts의 optional 필드가 지킨다.
 */
const posts = new Hono<AppEnv>();

const requirePostsCapability: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("stage", "auth");
  const { posts: store, postEvents } = c.get("container");
  if (!store || !postEvents) return c.notFound();
  c.set("stage", "handler");
  await next();
};

posts.use("/api/admin/posts/*", authMiddleware, ownerOnly, requirePostsCapability);

posts.get("/api/admin/posts", async (c) => {
  const { posts: store, postEvents } = c.get("container");
  const items = await listPosts({ posts: store!, postEvents: postEvents! });
  return c.json({ posts: items });
});

posts.get("/api/admin/posts/:slug", async (c) => {
  const { posts: store, postEvents } = c.get("container");
  const result = await readPost({ posts: store!, postEvents: postEvents! }, { slug: c.req.param("slug") });
  return c.json(result);
});

interface SaveDraftBody {
  category?: unknown;
  title?: unknown;
  summary?: unknown;
  tags?: unknown;
  body?: unknown;
  publishedAt?: unknown;
  coverImage?: unknown;
  project?: unknown;
  source?: unknown;
  featured?: unknown;
}

posts.put("/api/admin/posts/:slug", async (c) => {
  const { posts: store, postEvents } = c.get("container");
  const body = await parseJsonBody<SaveDraftBody>(c.req);

  // 파싱 가능한가(타입)만 여기서 본다. 길이 상한, enum 소속 같은 업무 규칙은
  // savePostDraft(application)가 본다.
  if (typeof body.category !== "string") throw new AppError("VALIDATION_ERROR", 400, "category가 필요합니다");
  if (typeof body.title !== "string") throw new AppError("VALIDATION_ERROR", 400, "title이 필요합니다");
  if (typeof body.summary !== "string") throw new AppError("VALIDATION_ERROR", 400, "summary가 필요합니다");
  if (!Array.isArray(body.tags) || !body.tags.every((t) => typeof t === "string")) {
    throw new AppError("VALIDATION_ERROR", 400, "tags는 문자열 배열이어야 합니다");
  }
  if (typeof body.body !== "string") throw new AppError("VALIDATION_ERROR", 400, "body가 필요합니다");

  const record = await savePostDraft(
    { posts: store!, postEvents: postEvents! },
    {
      slug: c.req.param("slug"),
      category: body.category,
      title: body.title,
      summary: body.summary,
      tags: body.tags,
      body: body.body,
      publishedAt: typeof body.publishedAt === "string" ? body.publishedAt : undefined,
      coverImage: typeof body.coverImage === "string" ? body.coverImage : undefined,
      project: typeof body.project === "string" ? body.project : undefined,
      source: typeof body.source === "string" ? body.source : undefined,
      featured: typeof body.featured === "boolean" ? body.featured : undefined,
      now: new Date(),
    },
  );
  return c.json({ record });
});

const TRANSITION_EVENTS = ["submit", "return", "publish", "unpublish", "archive", "restore"] as const;

function requireTransitionEvent(value: unknown): TransitionCommand {
  if (typeof value !== "string" || !(TRANSITION_EVENTS as readonly string[]).includes(value)) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      `event는 다음 중 하나여야 합니다: ${TRANSITION_EVENTS.join(", ")}`,
    );
  }
  return value as TransitionCommand;
}

posts.post("/api/admin/posts/:slug/transitions", async (c) => {
  const { posts: store, postEvents } = c.get("container");
  const body = await parseJsonBody<{ event?: unknown }>(c.req);
  const event = requireTransitionEvent(body.event);

  const result = await transitionPost(
    { posts: store!, postEvents: postEvents! },
    { slug: c.req.param("slug"), event, now: new Date() },
  );
  return c.json(result);
});

export default posts;
