import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { kvCorpusReader } from "../src/infrastructure/kv/KvCorpusReader";
import { AppError } from "../src/errors";

const corpus = () => kvCorpusReader(env.CORPUS);

describe("corpus", () => {
  beforeEach(async () => {
    // 격리 스토리지지만 명시적으로 정리
    await env.CORPUS.delete("persona:default");
    for (const k of (await env.CORPUS.list({ prefix: "posts:" })).keys) {
      await env.CORPUS.delete(k.name);
    }
  });

  it("persona()가 persona:default 본문을 반환한다", async () => {
    await env.CORPUS.put("persona:default", "너는 면접관이다");
    expect(await corpus().persona()).toBe("너는 면접관이다");
  });

  it("persona:default 없으면 CORPUS_READ_ERROR(500)를 던진다", async () => {
    await expect(corpus().persona()).rejects.toMatchObject({
      code: "CORPUS_READ_ERROR",
      status: 500,
    });
    await expect(corpus().persona()).rejects.toBeInstanceOf(AppError);
  });

  it("publishedPosts()가 posts: 접두 본문들을 반환한다", async () => {
    await env.CORPUS.put("posts:a", "글 A 본문");
    await env.CORPUS.put("posts:b", "글 B 본문");
    const posts = await corpus().publishedPosts();
    expect(posts.sort()).toEqual(["글 A 본문", "글 B 본문"]);
  });

  it("posts: 키가 없으면 빈 배열을 반환한다 (폴백)", async () => {
    expect(await corpus().publishedPosts()).toEqual([]);
  });
});
