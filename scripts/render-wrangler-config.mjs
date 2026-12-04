#!/usr/bin/env node
/**
 * GitHub Actions 배포가 쓰는 `workers/interview/wrangler.deploy.toml` 을 terraform 템플릿에서 만든다(ADR-048, C9K-474).
 *
 * 로컬에서는 terraform 이 같은 템플릿(`infra/terraform/templates/wrangler.deploy.toml.tftpl`)으로 이 파일을 만든다
 * (`infra/terraform/wrangler.tf`). CI 에는 terraform state 가 없으므로 같은 템플릿을 환경변수로 채운다.
 * 사본 템플릿을 두지 않는 것이 요점이다: 템플릿에 바인딩이 늘면 여기도 바로 실패해서 알린다.
 *
 * 템플릿은 terraform templatefile 의 `${name}` 단순 치환만 쓴다고 가정한다. `%{` 지시문이나 `$${` 이스케이프가
 * 생기면 해석하지 않고 실패한다(조용히 틀린 파일을 내지 않는다).
 *
 * 사용 (워크플로의 render 단계):
 *   node scripts/render-wrangler-config.mjs
 * 값은 TEMPLATE_INPUTS 의 환경변수 이름으로 받는다. 하나라도 비었거나 템플릿에 채우지 못한 `${…}` 가 남으면
 * 파일을 쓰지 않고 exit 1. 파일 내용은 출력하지 않는다(실제 KV id 와 ACCESS_AUD 가 들어 있다).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
export const TEMPLATE_PATH = 'infra/terraform/templates/wrangler.deploy.toml.tftpl'
export const OUTPUT_PATH = 'workers/interview/wrangler.deploy.toml'

/**
 * 템플릿 변수 -> 워크플로가 넘기는 환경변수. 템플릿 변수 집합과 정확히 같아야 한다(테스트가 본다).
 * secret: GitHub 시크릿으로 받는 값(로그에서 가려진다). 나머지는 GitHub 변수다(소유자 결정, 2026-12-04).
 */
export const TEMPLATE_INPUTS = {
  worker_name: { env: 'WORKER_NAME' },
  keys_id: { env: 'KV_KEYS_ID' },
  sessions_id: { env: 'KV_SESSIONS_ID' },
  counters_id: { env: 'KV_COUNTERS_ID' },
  corpus_id: { env: 'KV_CORPUS_ID' },
  drills_id: { env: 'KV_DRILLS_ID' },
  access_team_domain: { env: 'ACCESS_TEAM_DOMAIN' },
  anthropic_base_url: { env: 'ANTHROPIC_BASE_URL' },
  access_aud: { env: 'ACCESS_AUD', secret: true },
  owner_email: { env: 'OWNER_EMAIL', secret: true },
}

const PLACEHOLDER = /\$\{([^}]*)\}/g
const IDENT = /^[a-z_][a-z0-9_]*$/

/** 템플릿이 쓰는 변수 이름(중복 없이, 처음 나온 순서). 해석하지 않는 문법이 있으면 던진다. */
export function templateVariables(text) {
  if (text.includes('%{')) throw new Error('템플릿에 %{ 지시문이 있다: 이 렌더러는 ${name} 치환만 한다')
  if (text.includes('$${')) throw new Error('템플릿에 $${ 이스케이프가 있다: 이 렌더러는 ${name} 치환만 한다')
  const names = []
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1].trim()
    if (!IDENT.test(name)) throw new Error(`템플릿에 단순 변수가 아닌 식이 있다: \${${m[1]}}`)
    if (!names.includes(name)) names.push(name)
  }
  return names
}

/**
 * 템플릿을 env 로 채운다. 실패하면 값을 담지 않은 메시지로 던진다(시크릿이 오류 출력에 섞이지 않게).
 * - TEMPLATE_INPUTS 에 없는 템플릿 변수, 템플릿에 없는 입력: 목록이 어긋났다
 * - 빈 값: 변수나 시크릿을 아직 등록하지 않았다
 * - 따옴표, 역슬래시, 제어 문자: 모두 TOML 기본 문자열 안에 들어가므로 파일을 깨뜨린다
 * - 치환 뒤에 남은 `${`: 마지막 안전망
 */
export function renderTemplate(text, env, inputs = TEMPLATE_INPUTS) {
  const vars = templateVariables(text)
  const unknown = vars.filter((v) => !(v in inputs))
  if (unknown.length) throw new Error(`템플릿 변수에 대응하는 입력이 없다: ${unknown.join(', ')}`)
  const unused = Object.keys(inputs).filter((k) => !vars.includes(k))
  if (unused.length) throw new Error(`템플릿이 쓰지 않는 입력이 있다: ${unused.join(', ')}`)
  const missing = []
  const invalid = []
  const values = {}
  for (const v of vars) {
    const name = inputs[v].env
    const value = env[name]
    if (value === undefined || value.trim() === '') missing.push(name)
    else if (/["\\\u0000-\u001f\u007f]/.test(value)) invalid.push(name)
    else values[v] = value
  }
  if (missing.length) throw new Error(`값이 비어 있다: ${missing.join(', ')} (GitHub 변수와 시크릿을 확인하세요)`)
  if (invalid.length) throw new Error(`따옴표, 역슬래시, 줄바꿈 같은 문자가 든 값이 있다: ${invalid.join(', ')}`)
  const out = text.replace(PLACEHOLDER, (_, name) => values[name.trim()])
  if (out.includes('${')) throw new Error('치환 뒤에도 ${ 가 남았다')
  return out
}

function main() {
  const text = readFileSync(join(ROOT, TEMPLATE_PATH), 'utf8')
  let out
  try {
    out = renderTemplate(text, process.env)
  } catch (e) {
    console.error(`wrangler.deploy.toml 을 만들지 않았습니다: ${e.message}`)
    process.exit(1)
  }
  writeFileSync(join(ROOT, OUTPUT_PATH), out, { mode: 0o600 })
  console.log(`${OUTPUT_PATH} 를 만들었습니다 (변수 ${Object.keys(TEMPLATE_INPUTS).length}개, 내용은 출력하지 않음)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
