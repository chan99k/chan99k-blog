import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEMPLATE_INPUTS, TEMPLATE_PATH, OUTPUT_PATH, templateVariables, renderTemplate } from './render-wrangler-config.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

/** 모든 입력을 채운 가짜 env. 실제 값이 아니다 */
function fullEnv(overrides = {}) {
  const env = {}
  for (const { env: name } of Object.values(TEMPLATE_INPUTS)) env[name] = `test-${name.toLowerCase()}`
  return { ...env, ...overrides }
}

describe('템플릿과 입력 목록', () => {
  it('템플릿 변수와 TEMPLATE_INPUTS 가 정확히 같다', () => {
    expect(templateVariables(read(TEMPLATE_PATH)).sort()).toEqual(Object.keys(TEMPLATE_INPUTS).sort())
  })

  it('terraform(wrangler.tf)이 templatefile 에 넘기는 키와도 같다', () => {
    const tf = read('infra/terraform/wrangler.tf')
    const block = /templatefile\([^,]+,\s*\{([\s\S]*?)\}\)/.exec(tf)
    expect(block, 'wrangler.tf 에서 templatefile 호출을 찾지 못했다').not.toBeNull()
    const keys = [...block[1].matchAll(/^\s*([a-z_][a-z0-9_]*)\s*=/gm)].map((m) => m[1])
    expect(keys.sort()).toEqual(Object.keys(TEMPLATE_INPUTS).sort())
  })

  it('시크릿은 OWNER_EMAIL 과 ACCESS_AUD 둘뿐이다 (소유자 결정)', () => {
    const secrets = Object.values(TEMPLATE_INPUTS).filter((i) => i.secret).map((i) => i.env)
    expect(secrets.sort()).toEqual(['ACCESS_AUD', 'OWNER_EMAIL'])
  })

  it('출력 파일은 gitignore 대상인 wrangler.deploy.toml 이다', () => {
    expect(OUTPUT_PATH).toBe('workers/interview/wrangler.deploy.toml')
    expect(read('.gitignore')).toMatch(/^workers\/interview\/wrangler\.deploy\.toml$/m)
  })
})

describe('renderTemplate', () => {
  it('실제 템플릿을 채우면 ${ 가 남지 않고 값이 들어간다', () => {
    const out = renderTemplate(read(TEMPLATE_PATH), fullEnv())
    expect(out).not.toContain('${')
    expect(out).toContain('name = "test-worker_name"')
    expect(out).toContain('id = "test-kv_corpus_id"')
    expect(out).toContain('binding = "CORPUS"')
  })

  it('값이 비거나 없으면 이름만 담아 실패한다', () => {
    const tpl = read(TEMPLATE_PATH)
    expect(() => renderTemplate(tpl, fullEnv({ KV_CORPUS_ID: '' }))).toThrow(/KV_CORPUS_ID/)
    expect(() => renderTemplate(tpl, fullEnv({ OWNER_EMAIL: '   ' }))).toThrow(/OWNER_EMAIL/)
    const env = fullEnv()
    delete env.WORKER_NAME
    expect(() => renderTemplate(tpl, env)).toThrow(/WORKER_NAME/)
  })

  it('실패 메시지에 값이 섞이지 않는다', () => {
    const tpl = read(TEMPLATE_PATH)
    try {
      renderTemplate(tpl, fullEnv({ KV_KEYS_ID: '', OWNER_EMAIL: 'secret"value' }))
      expect.unreachable()
    } catch (e) {
      expect(e.message).not.toContain('secret')
    }
    try {
      renderTemplate(tpl, fullEnv({ OWNER_EMAIL: 'secret"value' }))
      expect.unreachable()
    } catch (e) {
      expect(e.message).toContain('OWNER_EMAIL')
      expect(e.message).not.toContain('secret"value')
    }
  })

  it('TOML 문자열을 깨뜨리는 값은 거부한다', () => {
    const tpl = read(TEMPLATE_PATH)
    for (const bad of ['a"b', 'a\\b', 'a\nb', 'a\tb']) {
      expect(() => renderTemplate(tpl, fullEnv({ ACCESS_TEAM_DOMAIN: bad }))).toThrow(/ACCESS_TEAM_DOMAIN/)
    }
  })

  it('템플릿 변수가 입력 목록에 없으면 실패한다', () => {
    expect(() => renderTemplate('a = "${worker_name}"\nb = "${new_thing}"', fullEnv())).toThrow(/new_thing/)
  })

  it('입력 목록에 있는데 템플릿이 쓰지 않으면 실패한다', () => {
    expect(() => renderTemplate('a = "${worker_name}"', fullEnv())).toThrow(/쓰지 않는 입력/)
  })

  it('입력과 템플릿이 맞으면 작은 템플릿도 채운다', () => {
    const inputs = { a: { env: 'A' }, b: { env: 'B' } }
    expect(renderTemplate('x = "${a}" y = "${ b }" z = "${a}"', { A: '1', B: '2' }, inputs)).toBe('x = "1" y = "2" z = "1"')
  })

  it('해석하지 않는 templatefile 문법은 던진다', () => {
    expect(() => templateVariables('%{ if x }a%{ endif }')).toThrow(/%\{/)
    expect(() => templateVariables('a = "$${literal}"')).toThrow(/\$\$\{/)
    expect(() => templateVariables('a = "${var.x}"')).toThrow(/단순 변수/)
    expect(() => templateVariables('a = "${upper(x)}"')).toThrow(/단순 변수/)
  })
})
