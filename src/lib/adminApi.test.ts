import { describe, it, expect, vi, afterEach } from "vitest";
import {
  ApiError,
  isNotLocalServer,
  isPostNotFound,
  isStateMismatch,
  isEventsBroken,
  isUnauthorized,
  listPosts,
  readPost,
  saveDraft,
  transitionPost,
} from "./adminApi";

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("listPosts", () => {
  it("성공 시 posts 배열을 그대로 돌려준다", async () => {
    const posts = [{ slug: "a", category: "spring", title: "T", status: "draft", state: "draft", updatedAt: "2026-01-01" }];
    vi.stubGlobal("fetch", vi.fn(async () => json(200, { posts })));
    await expect(listPosts()).resolves.toEqual(posts);
  });

  it("서버가 에러 코드를 주면 ApiError로 던진다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(403, { error: "ACCESS_FORBIDDEN", message: "owner만 사용할 수 있습니다" })),
    );
    await expect(listPosts()).rejects.toMatchObject({ code: "ACCESS_FORBIDDEN", status: 403 });
  });

  it("JSON이 아닌 404(다른 오리진에 떠 있을 때)는 NOT_LOCAL_SERVER로 구분한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>Not Found</html>", { status: 404, headers: { "content-type": "text/html" } })),
    );
    await expect(listPosts()).rejects.toMatchObject({ code: "NOT_LOCAL_SERVER", status: 404 });
  });
});

describe("readPost", () => {
  it("record/state/events를 그대로 돌려준다", async () => {
    const result = {
      record: { slug: "a", category: "spring", frontmatter: {}, body: "본문" },
      state: "review",
      events: [{ type: "created", at: "2026-01-01T00:00:00.000Z", actor: "owner" }],
    };
    vi.stubGlobal("fetch", vi.fn(async () => json(200, result)));
    await expect(readPost("a")).resolves.toEqual(result);
  });

  it("없는 슬러그는 POST_NOT_FOUND", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(404, { error: "POST_NOT_FOUND", message: "포스트를 찾을 수 없습니다" })),
    );
    const error = await readPost("none").catch((e) => e);
    expect(isPostNotFound(error)).toBe(true);
  });
});

describe("saveDraft", () => {
  it("PUT으로 보내고 record를 돌려준다", async () => {
    const record = { slug: "a", category: "spring", frontmatter: {}, body: "본문" };
    const fetchMock = vi.fn(async () => json(200, { record }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      saveDraft("a", { category: "spring", title: "T", summary: "S", tags: ["x"], body: "본문" }),
    ).resolves.toEqual(record);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/posts/a",
      expect.objectContaining({ method: "PUT", credentials: "include" }),
    );
  });

  it("검증 실패는 VALIDATION_ERROR", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(400, { error: "VALIDATION_ERROR", message: "title은 1~100자여야 합니다" })),
    );
    await expect(
      saveDraft("a", { category: "spring", title: "", summary: "S", tags: ["x"], body: "" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });
});

describe("transitionPost", () => {
  it("성공 시 state/event를 돌려준다", async () => {
    const result = { state: "review", event: { type: "submitted", at: "2026-01-01T00:00:00.000Z", actor: "owner" } };
    const fetchMock = vi.fn(async () => json(200, result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(transitionPost("a", "submit")).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/posts/a/transitions",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("허용되지 않는 전이는 POST_TRANSITION_INVALID", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(409, { error: "POST_TRANSITION_INVALID", message: "draft 상태에서 publish는 허용되지 않습니다" })),
    );
    await expect(transitionPost("a", "publish")).rejects.toMatchObject({
      code: "POST_TRANSITION_INVALID",
      status: 409,
    });
  });
});

describe("isUnauthorized", () => {
  it("INVALID_KEY, ACCESS_FORBIDDEN만 참", () => {
    expect(isUnauthorized(new ApiError("INVALID_KEY", 401, ""))).toBe(true);
    expect(isUnauthorized(new ApiError("ACCESS_FORBIDDEN", 403, ""))).toBe(true);
    expect(isUnauthorized(new ApiError("POST_NOT_FOUND", 404, ""))).toBe(false);
    expect(isUnauthorized(new Error("boom"))).toBe(false);
  });
});

describe("isNotLocalServer / isPostNotFound", () => {
  it("각자의 코드에만 참", () => {
    expect(isNotLocalServer(new ApiError("NOT_LOCAL_SERVER", 404, ""))).toBe(true);
    expect(isNotLocalServer(new ApiError("POST_NOT_FOUND", 404, ""))).toBe(false);
    expect(isPostNotFound(new ApiError("POST_NOT_FOUND", 404, ""))).toBe(true);
    expect(isPostNotFound(new ApiError("NOT_LOCAL_SERVER", 404, ""))).toBe(false);
  });
});

describe("isEventsBroken", () => {
  it("POST_EVENTS_BROKEN 에만 참 (어긋남 코드와 구분된다)", () => {
    expect(isEventsBroken(new ApiError("POST_EVENTS_BROKEN", 409, ""))).toBe(true);
    expect(isEventsBroken(new ApiError("POST_STATE_MISMATCH", 409, ""))).toBe(false);
    expect(isEventsBroken(new Error("boom"))).toBe(false);
  });
});

describe("isStateMismatch", () => {
  it("POST_STATE_MISMATCH 에만 참 (편집기가 자동 저장을 멈추는 신호)", () => {
    expect(isStateMismatch(new ApiError("POST_STATE_MISMATCH", 409, ""))).toBe(true);
    expect(isStateMismatch(new ApiError("POST_TRANSITION_INVALID", 409, ""))).toBe(false);
    expect(isStateMismatch(new Error("boom"))).toBe(false);
  });
});
