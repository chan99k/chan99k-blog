#!/usr/bin/env node
// 승인한 표현 후보를 운영 KV(DRILLS)에서 읽어 content/expressions/ 의 파일로 옮긴다 (C9K-430, 조각 7b).
//
// 사용(맥, 레포 루트): node scripts/export-expressions.mjs [--dry-run]
//       --local: 운영 KV 대신 `wrangler dev` 의 로컬 KV 를 읽는다(기본 설정 + --local). 수동 확인용이다
//       --persist-to <dir>: --local 과 함께, wrangler dev 를 --persist-to 로 띄웠을 때 같은 곳을 읽는다
// 선행: workers/interview/wrangler.deploy.toml 이 있어야 한다(terraform apply 가 만든다. 실 KV ID 가 여기 있다).
// 결과: 새 파일은 모두 status: draft 다. 내용을 읽고 published 로 바꾼 뒤 커밋하고 `npm run deploy` 한다.
//
// 이 스크립트는 KV 에 쓰지 않는다. 읽기(list, get)만 한다. 같은 후보를 두 번 옮기지 않는 것은 파일 이름과
// frontmatter 의 ref 로 보장한다(expressions-plan.mjs). 그래서 "옮김" 표시를 KV 에 되쓸 일이 없다.
//
// ops.md 를 따른다: 모든 kv 명령에 `-c wrangler.deploy.toml` 을 붙이고 `--remote` 는 붙이지 않는다
// (wrangler 3 의 kv 명령은 원격이 기본이고, v4 플래그인 --remote 를 주면 뒤 인자가 삼켜진다).
//
// ADR-044 의 쓰기 API 가 생기면 승인이 곧바로 커밋으로 이어지게 하고 이 스크립트를 걷어 낸다.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { planExpressions, refInFile } from './expressions-plan.mjs'

const REPO_ROOT = join(import.meta.dirname, '..')
const WORKER_DIR = join(REPO_ROOT, 'workers', 'interview')
const OUT_DIR = join(REPO_ROOT, 'content', 'expressions')
const local = process.argv.includes('--local')
// 로컬 KV 는 바인딩 이름으로 찾으므로 기본 설정(placeholder ID)으로도 맞는 곳을 읽는다
const CONFIG = local ? 'wrangler.toml' : 'wrangler.deploy.toml'
const PREFIX = 'candidate:'
const persistAt = process.argv.indexOf('--persist-to')
const persistTo = local && persistAt !== -1 ? process.argv[persistAt + 1] : undefined
const dryRun = process.argv.includes('--dry-run')

if (!local && !existsSync(join(WORKER_DIR, CONFIG))) {
  console.error(`[expressions] ${CONFIG} 가 없습니다. 기본 설정은 placeholder KV ID 라 엉뚱한 곳을 읽습니다`)
  process.exit(1)
}

// 배너와 경고는 stderr 로 나간다. 다만 프록시 환경 변수가 있으면 wrangler 3 이 안내 한 줄을 stdout 맨 앞에
// 찍는다(2026-12-03 컨테이너에서 확인). 그 줄만 떼고 나머지를 값으로 본다
const PROXY_BANNER = /^Proxy environment variables detected\.[^\n]*\n/

function wrangler(args) {
  const where = local ? ['--local', ...(persistTo ? ['--persist-to', persistTo] : [])] : []
  return execFileSync('npx', ['wrangler', 'kv', ...args, '-c', CONFIG, '--binding', 'DRILLS', ...where], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    cwd: WORKER_DIR,
  }).replace(PROXY_BANNER, '')
}

const keys = JSON.parse(wrangler(['key', 'list', '--prefix', PREFIX])).map((k) => k.name)
const sets = []
for (const key of keys) {
  try {
    sets.push(JSON.parse(wrangler(['key', 'get', key, '--text'])))
  } catch {
    // 키 이름에는 주체의 주소가 들어 있어 찍지 않는다
    sets.push(null)
  }
}

const existingRefs = existsSync(OUT_DIR)
  ? readdirSync(OUT_DIR)
      .filter((name) => name.endsWith('.md'))
      .map((name) => refInFile(readFileSync(join(OUT_DIR, name), 'utf8')))
      .filter((ref) => ref !== null)
  : []

const { write, skipped } = planExpressions(sets, existingRefs)

if (!dryRun) mkdirSync(OUT_DIR, { recursive: true })
for (const file of write) {
  if (!dryRun) writeFileSync(join(OUT_DIR, file.name), file.body, { flag: 'wx' })
  console.log(`${dryRun ? '[dry-run] ' : ''}wrote content/expressions/${file.name}`)
}
const counts = skipped.reduce((acc, s) => ({ ...acc, [s.reason]: (acc[s.reason] ?? 0) + 1 }), {})
console.log(`[expressions] 후보 문서 ${keys.length}개, 새 파일 ${write.length}개, 건너뜀 ${JSON.stringify(counts)}`)
if (write.length > 0 && !dryRun) {
  console.log('[expressions] 새 파일은 status: draft 입니다. 읽고 published 로 바꾼 뒤 커밋하고 npm run deploy 하세요')
}
