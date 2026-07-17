import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { getPersona, getPublishedPosts } from "../src/lib/corpus";
import { AppError } from "../src/types";

describe("corpus", () => {
  beforeEach(async () => {
    // 격리 스토리지지만 명시적으로 정리
    await env.CORPUS.delete("persona:default");
    for (const k of (await env.CORPUS.list({ prefix: "posts:" })).keys) {
      await env.CORPUS.delete(k.name);
    }
  });

  it("getPersona가 persona:default 본문을 반환한다", async () => {
    await env.CORPUS.put("persona:default", "너는 면접관이다");
    expect(await getPersona(env)).toBe("너는 면접관이다");
  });

  it("persona:default 없으면 CORPUS_READ_ERROR(500)를 던진다", async () => {
    await expect(getPersona(env)).rejects.toMatchObject({
      code: "CORPUS_READ_ERROR",
      status: 500,
    });
    await expect(getPersona(env)).rejects.toBeInstanceOf(AppError);
  });

  it("getPublishedPosts가 posts: 접두 본문들을 반환한다", async () => {
    await env.CORPUS.put("posts:a", "글 A 본문");
    await env.CORPUS.put("posts:b", "글 B 본문");
    const posts = await getPublishedPosts(env);
    expect(posts.sort()).toEqual(["글 A 본문", "글 B 본문"]);
  });

  it("posts: 키가 없으면 빈 배열을 반환한다 (폴백)", async () => {
    expect(await getPublishedPosts(env)).toEqual([]);
  });
});
