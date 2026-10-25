#!/usr/bin/env node
// 발행글(status:published)의 raw 본문 + SOUL.md 페르소나를 CORPUS KV에 업로드한다.
// 사용: node scripts/upload-corpus.mjs   (workers/interview/ 에서 실행)
// 선행: 레포 루트에서 `npm run build`로 .velite 생성, SOUL.md 존재,
//       terraform apply로 wrangler.deploy.toml 생성(실 KV ID가 여기 있다).
// 멱등: 기존 키 덮어쓰기. posts:index 미사용(Worker는 KV.list로 조회).
// 발행글이 아닌 posts: 키는 지운다. draft로 내린 글이 면접관 자료에 남지 않게 하려는 것이다(C9K-264).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const POSTS = JSON.parse(readFileSync(join(REPO_ROOT, ".velite", "posts.json"), "utf8"));
const SOUL = join(REPO_ROOT, "SOUL.md");
const tmp = mkdtempSync(join(tmpdir(), "corpus-"));

// 기본 설정(wrangler.toml)의 KV ID는 placeholder다. TF가 생성한 wrangler.deploy.toml을
// 명시하지 않으면 업로드가 성공한 것처럼 보이면서 프로덕션 코퍼스는 비어 있게 된다.
//
// NOTE: wrangler 3에서 kv 명령의 기본 대상은 원격이고 `--local`이 옵트인이다.
// `--remote`는 v4에서 생긴 플래그라 여기 붙이면 yargs가 뒤 인자를 삼켜 실패한다.
const CONFIG = "wrangler.deploy.toml";

const CWD = join(import.meta.dirname, "..");

function kvPut(key, filePath) {
  execFileSync(
    "npx",
    [
      "wrangler", "kv", "key", "put",
      "-c", CONFIG, "--binding", "CORPUS",
      key, "--path", filePath,
    ],
    { stdio: "inherit", cwd: CWD },
  );
}

function kvDelete(key) {
  execFileSync(
    "npx",
    ["wrangler", "kv", "key", "delete", "-c", CONFIG, "--binding", "CORPUS", key],
    { stdio: "inherit", cwd: CWD },
  );
}

// 배너와 경고는 stderr로 나가므로 stdout은 순수 JSON이다.
function kvListKeys(prefix) {
  const out = execFileSync(
    "npx",
    ["wrangler", "kv", "key", "list", "-c", CONFIG, "--binding", "CORPUS", "--prefix", prefix],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], cwd: CWD },
  );
  return JSON.parse(out).map((k) => k.name);
}

// 1) 발행글 본문
const published = POSTS.filter((p) => p.status === "published");
for (const post of published) {
  const f = join(tmp, `post-${post.slug}.txt`);
  writeFileSync(f, post.raw ?? "");
  kvPut(`posts:${post.slug}`, f);
  console.log(`uploaded posts:${post.slug}`);
}

// 2) 발행글이 아닌 글 키 삭제 (draft로 내렸거나 slug가 바뀐 글)
const keep = new Set(published.map((p) => `posts:${p.slug}`));
const stale = kvListKeys("posts:").filter((k) => !keep.has(k));
for (const key of stale) {
  kvDelete(key);
  console.log(`deleted ${key}`);
}

// 3) 페르소나
kvPut("persona:default", SOUL);
console.log("uploaded persona:default");

console.log(`\n완료: 발행글 ${published.length}건 + 페르소나 1건, 삭제 ${stale.length}건`);
