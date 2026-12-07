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

/** jobs 아래 잡 하나의 줄(머리 줄 포함)과 시작 위치 */
function job(name) {
  const i = lines.findIndex((l) => l === `  ${name}:`)
  expect(i, `${name} 잡을 찾지 못했다`).toBeGreaterThan(0)
  return { start: i, block: [lines[i], ...blockAfter(i)] }
}

/** 잡 안의 스텝 목록. 각 스텝은 `- ` 로 시작하는 줄부터 다음 스텝 앞까지의 줄 */
function stepsOf(name) {
  const { block } = job(name)
  const stepsIdx = block.findIndex((l) => l.trim() === 'steps:')
  expect(stepsIdx, `${name} 잡에 steps 가 없다`).toBeGreaterThan(0)
  const body = block.slice(stepsIdx + 1)
  const steps = []
  for (const l of body) {
    if (l.trimStart().startsWith('- ')) steps.push([l])
    else steps.at(-1)?.push(l)
  }
  return steps.map((s) => s.map((l) => l.trim().replace(/^- /, '')))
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
    const { start, block } = job('deploy')
    const end = start + block.length
    lines.forEach((l, i) => {
      if (isContent(l) && l.includes('secrets.')) {
        expect(i, `${i + 1}행: deploy 잡 밖에서 시크릿을 읽는다`).toBeGreaterThan(start)
        expect(i, `${i + 1}행: deploy 잡 밖에서 시크릿을 읽는다`).toBeLessThan(end + 1)
      }
    })
  })

  it('워크플로와 잡 수준의 env 가 없다: 토큰은 스텝 env 에만 둔다', () => {
    expect(lines.filter((l) => /^env:/.test(l))).toEqual([])
    expect(lines.filter((l) => /^ {4}env:/.test(l))).toEqual([])
  })

  it('Cloudflare 토큰은 deploy.mjs --ci-deploy 를 부르는 스텝에만 간다', () => {
    const withToken = Object.values({ build: stepsOf('build'), deploy: stepsOf('deploy'), root: stepsOf('root'), worker: stepsOf('worker'), resolve: stepsOf('resolve') })
      .flat()
      .filter((step) => step.some((l) => l.includes('CLOUDFLARE_API_TOKEN')))
    expect(withToken.length).toBe(2)
    for (const step of withToken) expect(step.find((l) => l.startsWith('run:'))).toMatch(/^run: node scripts\/deploy\.mjs --ci-deploy( --corpus-only)?$/)
  })

  it('잡은 resolve, build, root, worker, deploy 다', () => {
    expect(childKeys(blockAfter(topLevel('jobs')))).toEqual(['resolve', 'build', 'root', 'worker', 'deploy'])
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
  it('빌드, 배포, 업로드는 deploy.mjs 의 CI 모드로만 한다: wrangler 를 직접 부르지 않는다', () => {
    const runs = lines.filter((l) => /^\s*(-\s+)?run:/.test(l)).map((l) => l.trim())
    expect(runs).toContain('run: node scripts/deploy.mjs --ci-build')
    expect(runs).toContain('run: node scripts/deploy.mjs --ci-deploy')
    expect(runs).toContain('run: node scripts/deploy.mjs --ci-deploy --corpus-only')
    expect(runs.filter((r) => /deploy\.mjs --ci(\s|$)/.test(r))).toEqual([])
    // 여러 줄 run 블록까지 보도록 주석, 이름, 설명이 아닌 모든 줄을 본다
    for (const l of lines.filter((l) => isContent(l) && !/^\s*(-\s+)?(name|description):/.test(l))) expect(l.trim()).not.toMatch(/(^|[\s:])(npx\s+)?wrangler\s/)
  })

  it('--remote 를 어디에도 쓰지 않는다 (wrangler 3, ops.md)', () => {
    expect(text).not.toContain('--remote')
  })
})

describe('빌드와 배포의 분리 (C9K-493)', () => {
  it('build 잡에는 environment 도 시크릿도 없다', () => {
    const { block } = job('build')
    expect(block.filter((l) => /^\s*environment:/.test(l))).toEqual([])
    expect(block.filter((l) => l.includes('secrets.'))).toEqual([])
    expect(block.filter((l) => /CLOUDFLARE|ACCESS_AUD|OWNER_EMAIL/.test(l))).toEqual([])
  })

  it('build 잡은 deploy.mjs --ci-build 로 빌드하고 Giscus 식별자는 레포 수준 vars 로 읽는다', () => {
    const steps = stepsOf('build')
    const build = steps.find((s) => s.includes('run: node scripts/deploy.mjs --ci-build'))
    expect(build, 'build 잡에 --ci-build 스텝이 없다').toBeDefined()
    expect(build).toContain('NEXT_PUBLIC_GISCUS_REPO_ID: ${{ vars.NEXT_PUBLIC_GISCUS_REPO_ID }}')
    expect(build).toContain('NEXT_PUBLIC_GISCUS_CATEGORY_ID: ${{ vars.NEXT_PUBLIC_GISCUS_CATEGORY_ID }}')
    expect(job('deploy').block.filter((l) => l.includes('NEXT_PUBLIC_'))).toEqual([])
  })

  it('build 잡은 out/, .velite, .build-sha 를 숨김 파일까지 올리고 artifact id 와 digest 를 출력한다', () => {
    const upload = stepsOf('build').find((s) => s.some((l) => l.startsWith('uses: actions/upload-artifact@')))
    expect(upload, 'upload-artifact 스텝이 없다').toBeDefined()
    expect(upload).toContain('id: upload')
    for (const p of ['out/', '.velite/', '.build-sha']) expect(upload, p).toContain(p)
    expect(upload).toContain('include-hidden-files: true')
    expect(upload).toContain('if-no-files-found: error')
    // 승인 대기 동안 artifact 가 사라지지 않게 3일 둔다
    expect(upload).toContain('retention-days: 3')
    const block = job('build').block.map((l) => l.trim())
    expect(block).toContain('artifact-id: ${{ steps.upload.outputs.artifact-id }}')
    expect(block).toContain('artifact-digest: ${{ steps.upload.outputs.artifact-digest }}')
  })

  it('build 잡은 corpus_only 여도 돈다 (corpus_only 도 같은 artifact 를 쓴다)', () => {
    expect(job('build').block.filter((l) => /^\s{4}if:/.test(l))).toEqual([])
  })

  it('deploy 잡은 build 잡을 기다리고 그 성공을 직접 확인한다', () => {
    const block = job('deploy').block.map((l) => l.trim())
    const needs = block.find((l) => l.startsWith('needs:'))
    expect(needs).toMatch(/\bbuild\b/)
    expect(job('deploy').block.join('\n')).toContain("needs.build.result == 'success'")
  })

  it('deploy 잡은 빌드하지 않는다: npm run build, next build, velite, --ci-build, 루트 npm ci 가 없다', () => {
    const { block } = job('deploy')
    const content = block.filter(isContent).join('\n')
    expect(content).not.toMatch(/npm run build|next build|velite build|npx velite|--ci-build/)
    // npm ci 는 워커 디렉터리에서만 한다 (루트 의존성은 빌드에만 필요하다)
    for (const step of stepsOf('deploy').filter((s) => s.some((l) => /^run: npm ci$/.test(l)))) {
      expect(step).toContain('working-directory: workers/interview')
    }
  })

  it('deploy 잡은 build 잡의 artifact 를 id 로 받아 digest 를 build 잡 출력과 맞춘 뒤 배포한다', () => {
    const steps = stepsOf('deploy')
    const dlIdx = steps.findIndex((s) => s.some((l) => l.startsWith('uses: actions/download-artifact@')))
    expect(dlIdx, 'download-artifact 스텝이 없다').toBeGreaterThan(0)
    const dl = steps[dlIdx]
    expect(dl).toContain('artifact-ids: ${{ needs.build.outputs.artifact-id }}')
    expect(dl).toContain('skip-decompress: true')
    expect(dl).toContain('digest-mismatch: error')
    const verifyIdx = steps.findIndex((s) => s.includes('EXPECTED_DIGEST: ${{ needs.build.outputs.artifact-digest }}'))
    expect(verifyIdx, 'digest 확인 스텝이 없다').toBeGreaterThan(dlIdx)
    expect(steps[verifyIdx].join('\n')).toMatch(/sha256sum/)
    const deployIdx = steps.findIndex((s) => s.includes('run: node scripts/deploy.mjs --ci-deploy'))
    expect(deployIdx).toBeGreaterThan(verifyIdx)
  })

  it('배포 스텝은 resolve 잡의 sha 를 DEPLOY_SHA 로 넘겨 .build-sha 와 맞춰 보게 한다', () => {
    for (const step of stepsOf('deploy').filter((s) => s.some((l) => l.startsWith('run: node scripts/deploy.mjs --ci-deploy')))) {
      expect(step).toContain('DEPLOY_SHA: ${{ needs.resolve.outputs.sha }}')
    }
  })
})
