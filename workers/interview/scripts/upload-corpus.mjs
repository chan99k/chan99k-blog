#!/usr/bin/env node
// 발행글(status:published)의 raw 본문 + SOUL.md 페르소나를 CORPUS KV에 업로드한다.
// 사용: 보통은 레포 루트의 `npm run deploy` 가 배포 뒤에 이 스크립트를 실행한다(ADR-045 결정 2).
//       따로 돌릴 때는 workers/interview/ 에서 node scripts/upload-corpus.mjs
// 선행: 레포 루트에서 `npm run build`로 .velite 생성, SOUL.md 존재,
//       terraform apply로 wrangler.deploy.toml 생성(실 KV ID가 여기 있다).
// 멱등: 기존 키 덮어쓰기. posts:index 미사용(Worker는 KV.list로 조회).
// 발행글이 아닌 posts: 키는 지운다. draft로 내린 글이 면접관 자료에 남지 않게 하려는 것이다(C9K-264).
// 채팅의 공개 자료(public:)도 함께 올린다(조각 5, C9K-432). 묶음이 상한을 넘으면 아무것도 쓰기 전에 멈춘다.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planCorpus, planPublicCorpus, PUBLIC_PREFIX } from "./corpus-plan.mjs";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const readVelite = (name) => JSON.parse(readFileSync(join(REPO_ROOT, ".velite", `${name}.json`), "utf8"));
const POSTS = readVelite("posts");
const PROJECTS = readVelite("projects");
const FAQS = readVelite("faq");
const EXPRESSIONS = readVelite("expressions");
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

// 무엇을 올리고 지울지는 corpus-plan.mjs 가 정한다(발행된 것만 올리고 나머지는 지운다).
// 계획을 둘 다 먼저 세운다. 공개 묶음이 상한을 넘어 던지면 KV 에 아무것도 쓰지 않은 채 멈춘다.
// 소개 문단(about)은 아직 넘기지 않는다. 소개 본문은 src/lib/profile.ts 에 있고 비어 있다(소유자가 쓰는 중).
const plan = planCorpus(POSTS, kvListKeys("posts:"));
const publicPlan = planPublicCorpus(
  { posts: POSTS, projects: PROJECTS, faqs: FAQS, expressions: EXPRESSIONS, about: [] },
  kvListKeys(PUBLIC_PREFIX),
);
console.log(`공개 묶음: 약 ${publicPlan.tokens}토큰`);

// 1) 발행글 본문(면접관)과 공개 자료(채팅)
for (const { key, body } of [...plan.put, ...publicPlan.put]) {
  const f = join(tmp, `${key.replace(/:/g, "-")}.txt`);
  writeFileSync(f, body);
  kvPut(key, f);
  console.log(`uploaded ${key}`);
}

// 2) 발행된 것이 아닌 키 삭제 (draft로 내렸거나 slug가 바뀐 것)
for (const key of [...plan.del, ...publicPlan.del]) {
  kvDelete(key);
  console.log(`deleted ${key}`);
}

// 3) 페르소나
kvPut("persona:default", SOUL);
console.log("uploaded persona:default");

console.log(
  `\n완료: 발행글 ${plan.put.length}건 + 공개 자료 ${publicPlan.put.length}건 + 페르소나 1건, ` +
    `삭제 ${plan.del.length + publicPlan.del.length}건`,
);
