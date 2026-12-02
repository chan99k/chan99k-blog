#!/usr/bin/env node
// 발행글(status:published)의 raw 본문 + 발행된 FAQ + SOUL.md 페르소나를 CORPUS KV에 업로드한다.
// 사용: 보통은 레포 루트의 `npm run deploy` 가 배포 뒤에 이 스크립트를 실행한다(ADR-045 결정 2).
//       따로 돌릴 때는 workers/interview/ 에서 node scripts/upload-corpus.mjs
// 선행: 레포 루트에서 `npm run build`로 .velite 생성, SOUL.md 존재,
//       terraform apply로 wrangler.deploy.toml 생성(실 KV ID가 여기 있다).
// 멱등: 기존 키 덮어쓰기. posts:index 미사용(Worker는 KV.list로 조회).
// 발행글이 아닌 posts: 키는 지운다. draft로 내린 글이 면접관 자료에 남지 않게 하려는 것이다(C9K-264).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planCorpus } from "./corpus-plan.mjs";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const POSTS = JSON.parse(readFileSync(join(REPO_ROOT, ".velite", "posts.json"), "utf8"));
// FAQ 는 아직 없을 수도 있다(콘텐츠가 없으면 velite 가 빈 배열을 쓴다)
const FAQS = existsSync(join(REPO_ROOT, ".velite", "faq.json"))
  ? JSON.parse(readFileSync(join(REPO_ROOT, ".velite", "faq.json"), "utf8"))
  : [];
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

// 무엇을 올리고 지울지는 corpus-plan.mjs 가 정한다(발행글과 발행된 FAQ 만 올리고 나머지 posts:, faq: 키는 지운다).
const plan = planCorpus(POSTS, [...kvListKeys("posts:"), ...kvListKeys("faq:")], FAQS);

// 1) 발행글 본문과 발행된 FAQ
for (const { key, body } of plan.put) {
  const f = join(tmp, `${key.replace(":", "-")}.txt`);
  writeFileSync(f, body);
  kvPut(key, f);
  console.log(`uploaded ${key}`);
}

// 2) 발행되지 않은 글과 FAQ 키 삭제 (draft로 내렸거나 slug가 바뀐 것)
for (const key of plan.del) {
  kvDelete(key);
  console.log(`deleted ${key}`);
}

// 3) 페르소나
kvPut("persona:default", SOUL);
console.log("uploaded persona:default");

console.log(`\n완료: 발행글과 FAQ ${plan.put.length}건 + 페르소나 1건, 삭제 ${plan.del.length}건`);
