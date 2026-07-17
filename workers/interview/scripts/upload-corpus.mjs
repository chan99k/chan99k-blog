#!/usr/bin/env node
// 발행글(status:published)의 raw 본문 + SOUL.md 페르소나를 CORPUS KV에 업로드한다.
// 사용: node scripts/upload-corpus.mjs   (workers/interview/ 에서 실행)
// 선행: 레포 루트에서 `npm run build`로 .velite 생성, SOUL.md 존재.
// 멱등: 기존 키 덮어쓰기. posts:index 미사용(Worker는 KV.list로 조회).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const POSTS = JSON.parse(readFileSync(join(REPO_ROOT, ".velite", "posts.json"), "utf8"));
const SOUL = join(REPO_ROOT, "SOUL.md");
const tmp = mkdtempSync(join(tmpdir(), "corpus-"));

function kvPut(key, filePath) {
  execFileSync(
    "npx",
    ["wrangler", "kv", "key", "put", "--binding", "CORPUS", key, "--path", filePath],
    { stdio: "inherit", cwd: join(import.meta.dirname, "..") },
  );
}

// 1) 발행글 본문
const published = POSTS.filter((p) => p.status === "published");
for (const post of published) {
  const f = join(tmp, `post-${post.slug}.txt`);
  writeFileSync(f, post.raw ?? "");
  kvPut(`posts:${post.slug}`, f);
  console.log(`uploaded posts:${post.slug}`);
}

// 2) 페르소나
kvPut("persona:default", SOUL);
console.log("uploaded persona:default");

console.log(`\n완료: 발행글 ${published.length}건 + 페르소나 1건`);
