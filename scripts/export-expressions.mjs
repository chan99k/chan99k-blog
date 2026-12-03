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
import { isLiveRecord, planExpressions, refInFile, setsMatchingKeys } from './expressions-plan.mjs'

const REPO_ROOT = join(import.meta.dirname, '..')
const WORKER_DIR = join(REPO_ROOT, 'workers', 'interview')
const OUT_DIR = join(REPO_ROOT, 'content', 'expressions')
const local = process.argv.includes('--local')
// 로컬 KV 는 바인딩 이름으로 찾으므로 기본 설정(placeholder ID)으로도 맞는 곳을 읽는다
const CONFIG = local ? 'wrangler.toml' : 'wrangler.deploy.toml'
const PREFIX = 'candidate:'
const persistAt = process.argv.indexOf('--persist-to')
const persistTo = persistAt !== -1 ? process.argv[persistAt + 1] : undefined
// --local 없이 --persist-to 를 주면 운영을 읽게 된다. 조용히 무시하지 않고 멈춘다
if (persistTo !== undefined && !local) {
  console.error('[expressions] --persist-to 는 --local 과 함께만 씁니다. 운영 KV 를 읽으려면 둘 다 빼세요')
  process.exit(1)
}
if (persistAt !== -1 && !persistTo) {
  console.error('[expressions] --persist-to 뒤에 디렉터리가 없습니다')
  process.exit(1)
}
const dryRun = process.argv.includes('--dry-run')

if (!local && !existsSync(join(WORKER_DIR, CONFIG))) {
  console.error(`[expressions] ${CONFIG} 가 없습니다. 기본 설정은 placeholder KV ID 라 엉뚱한 곳을 읽습니다`)
  process.exit(1)
}

// 배너와 경고는 stderr 로 나간다. 다만 프록시 환경 변수가 있으면 wrangler 3 이 안내 한 줄을 stdout 맨 앞에
// 찍는다(2026-12-03 컨테이너에서 확인). 그 줄만 떼고 나머지를 값으로 본다
const PROXY_BANNER = /^Proxy environment variables detected\.[^\n]*\n/

/**
 * wrangler 가 실패하면(인증, 네트워크, 설정) 깨진 값으로 세지 않고 멈춘다. 일부만 읽은 채로 계획을 세우면
 * 옮겨야 할 표현을 빠뜨린 것을 "건너뜀"으로 보게 된다
 */
function wrangler(args) {
  const where = local ? ['--local', ...(persistTo ? ['--persist-to', persistTo] : [])] : []
  try {
    return execFileSync('npx', ['wrangler', 'kv', ...args, '-c', CONFIG, '--binding', 'DRILLS', ...where], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      cwd: WORKER_DIR,
    }).replace(PROXY_BANNER, '')
  } catch {
    // 키 이름에는 주체의 주소가 들어 있어 명령을 그대로 찍지 않는다
    console.error(`[expressions] wrangler kv ${args[0]} ${args[1]} 가 실패했습니다. 로그인과 설정을 확인하세요. 아무 파일도 쓰지 않았습니다`)
    process.exit(1)
  }
}

/** 값 하나를 읽어 JSON 으로 푼다. 없으면 undefined, JSON 이 아니면 null 이다 */
function getJson(key) {
  const text = wrangler(['key', 'get', key, '--text'])
  // wrangler 3 은 없는 키에 오류 대신 이 문구를 찍고 종료 코드 0 으로 끝난다. 그래서 세션 기록이 없는 후보
  // 하나 때문에 전체가 멈추지 않는다(3.114.17, --local --persist-to 로 확인. 2026-12-03). 운영 KV 에서의
  // 종료 코드는 확인하지 않았다. 0 이 아니면 wrangler() 가 전체를 멈춘다(아무 파일도 쓰지 않는다)
  if (text.trim() === 'Value not found') return undefined
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

let keys
try {
  keys = JSON.parse(wrangler(['key', 'list', '--prefix', PREFIX])).map((k) => k.name)
} catch {
  console.error('[expressions] 키 목록을 읽지 못했습니다(JSON 이 아닙니다). 아무 파일도 쓰지 않았습니다')
  process.exit(1)
}
// 키와 본문의 주인이 다른 문서는 뺀다(워커의 승인 API 와 같은 기준)
const { sets, mismatched } = setsMatchingKeys(keys.map((key) => ({ key, value: getJson(key) })))

// 지운 세션의 후보를 옮기지 않으려고 세션 기록을 읽는다(워커의 승인 API 와 같은 기준)
const liveSessionIds = new Set()
for (const set of sets) {
  if (typeof set?.keyId !== 'string' || typeof set?.sessionId !== 'string') continue
  const record = getJson(`session:${set.keyId}:${set.sessionId}`)
  if (isLiveRecord(record, set)) liveSessionIds.add(set.sessionId)
}

const existingRefs = existsSync(OUT_DIR)
  ? readdirSync(OUT_DIR)
      .filter((name) => name.endsWith('.md'))
      .map((name) => refInFile(readFileSync(join(OUT_DIR, name), 'utf8')))
      .filter((ref) => ref !== null)
  : []

const { write, skipped } = planExpressions(sets, existingRefs, liveSessionIds)

if (!dryRun) mkdirSync(OUT_DIR, { recursive: true })
for (const file of write) {
  if (!dryRun) writeFileSync(join(OUT_DIR, file.name), file.body, { flag: 'wx' })
  console.log(`${dryRun ? '[dry-run] ' : ''}wrote content/expressions/${file.name}`)
}
const counts = skipped.reduce((acc, s) => ({ ...acc, [s.reason]: (acc[s.reason] ?? 0) + 1 }), {})
if (mismatched > 0) counts['key-mismatch'] = mismatched
console.log(`[expressions] 후보 문서 ${keys.length}개, 새 파일 ${write.length}개, 건너뜀 ${JSON.stringify(counts)}`)
if (write.length > 0 && !dryRun) {
  console.log('[expressions] 새 파일은 status: draft 입니다. 읽고 published 로 바꾼 뒤 커밋하고 npm run deploy 하세요')
}
