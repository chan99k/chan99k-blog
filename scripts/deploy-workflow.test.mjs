import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEMPLATE_INPUTS } from './render-wrangler-config.mjs'

// 배포 워크플로의 계약을 글자로 검사한다(ADR-048). YAML 파서를 의존성으로 들이지 않으려고
// 들여쓰기 기준으로만 읽는다. 워크플로를 고칠 때 이 테스트가 못 읽으면 실패하도록 짰다.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const WORKFLOW_PATH = '.github/workflows/deploy.yml'
const text = readFileSync(join(ROOT, WORKFLOW_PATH), 'utf8')
const lines = text.split('\n')

const indentOf = (line) => line.length - line.trimStart().length
const isContent = (line) => line.trim() !== '' && !line.trimStart().startsWith('#')

/** `key:` 줄 다음부터 들여쓰기가 그보다 깊은 줄까지(주석과 빈 줄 제외) */
function blockAfter(index) {
  const base = indentOf(lines[index])
  const out = []
  for (let i = index + 1; i < lines.length; i++) {
    if (!isContent(lines[i])) continue
    if (indentOf(lines[i]) <= base) break
    out.push(lines[i])
  }
  return out
}

/** 블록 안에서 가장 얕은 들여쓰기의 키 이름 */
function childKeys(block) {
  if (block.length === 0) return []
  const min = Math.min(...block.map(indentOf))
  return block.filter((l) => indentOf(l) === min).map((l) => l.trim().replace(/:.*$/, ''))
}

function topLevel(key) {
  const i = lines.findIndex((l) => l === `${key}:` || l.startsWith(`${key}: `))
  expect(i, `최상위 ${key} 를 찾지 못했다`).toBeGreaterThanOrEqual(0)
  return i
}

describe('배포 워크플로 트리거', () => {
  it('트리거는 workflow_dispatch 하나뿐이다: push, pull_request 로는 배포하지 않는다', () => {
    expect(childKeys(blockAfter(topLevel('on')))).toEqual(['workflow_dispatch'])
  })

  it('on 이 한 줄 표기(on: push 같은)나 목록이 아니다', () => {
    expect(lines.filter((l) => /^(on|"on"|'on'|true):/.test(l))).toEqual(['on:'])
  })

  it('입력은 sha 와 corpus_only 다', () => {
    const dispatch = lines.findIndex((l) => l.trim() === 'workflow_dispatch:')
    const inputs = blockAfter(dispatch)
    expect(childKeys(inputs)).toEqual(['inputs'])
    const inputsIdx = lines.findIndex((l, i) => i > dispatch && l.trim() === 'inputs:')
    expect(childKeys(blockAfter(inputsIdx))).toEqual(['sha', 'corpus_only'])
  })
})

describe('배포 워크플로 권한과 동시성', () => {
  it('권한은 contents: read 하나다', () => {
    expect(blockAfter(topLevel('permissions')).map((l) => l.trim())).toEqual(['contents: read'])
    // 잡 단위로 권한을 넓히지 않는다
    expect(lines.filter((l) => l.trim() === 'permissions:' && indentOf(l) > 0)).toEqual([])
  })

  it('배포는 겹치지 않고 진행 중인 배포를 취소하지 않는다', () => {
    const block = blockAfter(topLevel('concurrency')).map((l) => l.trim())
    expect(block).toContain('cancel-in-progress: false')
    expect(block.some((l) => l.startsWith('group: '))).toBe(true)
  })

  it('deploy 잡은 environment production 에서 돈다', () => {
    const deploy = lines.findIndex((l) => l === '  deploy:')
    expect(deploy).toBeGreaterThan(0)
    expect(blockAfter(deploy).map((l) => l.trim())).toContain('environment: production')
  })

  it('시크릿은 deploy 잡에서만 읽는다', () => {
    const deploy = lines.findIndex((l) => l === '  deploy:')
    lines.forEach((l, i) => {
      if (l.includes('secrets.')) expect(i, `${i + 1}행: deploy 잡 밖에서 시크릿을 읽는다`).toBeGreaterThan(deploy)
    })
  })

  it('서드파티 액션은 커밋 sha 로 고정한다', () => {
    const uses = lines.filter((l) => /^\s*-?\s*uses:/.test(l))
    expect(uses.length).toBeGreaterThan(0)
    for (const l of uses) expect(l, l.trim()).toMatch(/uses:\s+[\w.-]+\/[\w.-]+@[0-9a-f]{40}(\s|$)/)
  })
})

describe('wrangler.deploy.toml 렌더링 단계', () => {
  it('render 단계가 넘기는 환경변수는 TEMPLATE_INPUTS 와 정확히 같고, 시크릿과 변수의 출처가 맞다', () => {
    const render = lines.findIndex((l) => l.trim() === '- id: render')
    expect(render, 'render 단계(id: render)를 찾지 못했다').toBeGreaterThan(0)
    const envIdx = lines.findIndex((l, i) => i > render && l.trim() === 'env:')
    const envLines = blockAfter(envIdx).map((l) => l.trim())
    const passed = Object.fromEntries(envLines.map((l) => {
      const m = /^([A-Z0-9_]+): \$\{\{ (secrets|vars)\.([A-Z0-9_]+) \}\}$/.exec(l)
      expect(m, `읽지 못한 env 줄: ${l}`).not.toBeNull()
      expect(m[3], `${m[1]} 는 같은 이름의 값을 받아야 한다`).toBe(m[1])
      return [m[1], m[2]]
    }))
    const expected = Object.fromEntries(Object.values(TEMPLATE_INPUTS).map((i) => [i.env, i.secret ? 'secrets' : 'vars']))
    expect(passed).toEqual(expected)
  })
})

describe('배포 명령', () => {
  it('배포와 업로드는 deploy.mjs --ci 로만 한다: wrangler 를 직접 부르지 않는다', () => {
    const runs = lines.filter((l) => /^\s*(-\s+)?run:/.test(l)).map((l) => l.trim())
    expect(runs).toContain('run: node scripts/deploy.mjs --ci')
    expect(runs).toContain('run: node scripts/deploy.mjs --ci --corpus-only')
    // 여러 줄 run 블록까지 보도록 주석, 이름, 설명이 아닌 모든 줄을 본다
    for (const l of lines.filter((l) => isContent(l) && !/^\s*(-\s+)?(name|description):/.test(l))) expect(l.trim()).not.toMatch(/(^|[\s:])(npx\s+)?wrangler\s/)
  })

  it('--remote 를 어디에도 쓰지 않는다 (wrangler 3, ops.md)', () => {
    expect(text).not.toContain('--remote')
  })
})
