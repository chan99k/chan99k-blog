import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { filePostStore, jsonlPostEventLog } from "./adapters";
import { listPosts } from "../src/application/usecases/ListPosts";
import { readPost } from "../src/application/usecases/ReadPost";
import { transitionPost } from "../src/application/usecases/TransitionPost";

/**
 * 로컬 어드민(`npm run demo`)이 쓰는 실제 파일 어댑터로 이관 글 전이를 끝까지 돌린다(C9K-366).
 * 저장소는 임시 디렉터리다 - 레포의 content/posts 는 건드리지 않는다.
 */

const NOW = new Date("2026-12-04T03:00:00.000Z");

const legacyFile = (status: string) => `---
title: "이관 글"
summary: "요약"
publishedAt: 2026-02-27
category: backend
tags: ["a", "b"]
status: ${status}
---
## 본문

그대로 남아야 하는 본문
`;

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "c9k-366-"));
  await mkdir(path.join(root, "content", "posts", "backend"), { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("이벤트 로그가 없는 기존 글을 로컬 어드민에서 전이한다", () => {
  it("published -> draft -> published 를 오가며 frontmatter 와 jsonl 이 함께 바뀐다", async () => {
    const file = path.join(root, "content", "posts", "backend", "legacy.md");
    await writeFile(file, legacyFile("published"), "utf8");
    const deps = { posts: filePostStore(root), postEvents: jsonlPostEventLog(root) };

    expect((await listPosts(deps))[0].state).toBe("published");
    expect((await readPost(deps, { slug: "legacy" })).state).toBe("published");

    await transitionPost(deps, { slug: "legacy", event: "unpublish", now: NOW });
    let raw = await readFile(file, "utf8");
    expect(raw).toMatch(/^status: draft$/m);
    expect(raw).toContain("그대로 남아야 하는 본문");
    expect((await listPosts(deps))[0].state).toBe("draft");
    expect((await readPost(deps, { slug: "legacy" })).state).toBe("draft");

    await transitionPost(deps, { slug: "legacy", event: "submit", now: NOW });
    await transitionPost(deps, { slug: "legacy", event: "publish", now: NOW });
    raw = await readFile(file, "utf8");
    expect(raw).toMatch(/^status: published$/m);

    const log = await readFile(path.join(root, "content", ".events", "legacy.jsonl"), "utf8");
    const types = log.trim().split("\n").map((line) => JSON.parse(line) as { type: string; adoptedFrom?: string });
    expect(types.map((e) => e.type)).toEqual(["created", "unpublished", "submitted", "published"]);
    expect(types[0].adoptedFrom).toBe("published");
    expect((await listPosts(deps))[0].state).toBe("published");
    expect((await readPost(deps, { slug: "legacy" })).state).toBe("published");
  });
});

describe("이벤트 로그가 잘린 글을 로컬 어드민에서 연다 (C9K-366 후속)", () => {
  it("실제 jsonl 에 잘린 줄이 있어도 읽기는 열리고, 저장과 전이는 409 로 파일을 그대로 둔다", async () => {
    const file = path.join(root, "content", "posts", "backend", "cut.md");
    await writeFile(file, legacyFile("draft"), "utf8");
    await mkdir(path.join(root, "content", ".events"), { recursive: true });
    const logFile = path.join(root, "content", ".events", "cut.jsonl");
    await writeFile(logFile, '{"type":"created","at":"2026-01-01T00:00:00.000Z","actor":"owner"}\n{"type":"edited","at":', "utf8");
    const deps = { posts: filePostStore(root), postEvents: jsonlPostEventLog(root) };

    expect((await listPosts(deps))[0]).toMatchObject({ state: "draft", eventsBroken: true });
    expect(await readPost(deps, { slug: "cut" })).toMatchObject({ state: "draft", eventsBroken: true });

    const fileBefore = await readFile(file, "utf8");
    const logBefore = await readFile(logFile, "utf8");
    await expect(transitionPost(deps, { slug: "cut", event: "submit", now: NOW })).rejects.toMatchObject({
      code: "POST_EVENTS_BROKEN",
      status: 409,
    });
    expect(await readFile(file, "utf8")).toBe(fileBefore);
    expect(await readFile(logFile, "utf8")).toBe(logBefore);
  });
});
