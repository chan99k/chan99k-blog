import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findDirtyPaths, BUILD_INPUT_PREFIXES, DEPLOY_STEPS, runSteps, failureMessage } from './deploy.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * package.json 의 build, postbuild, deploy 가 부르는 scripts/*.mjs 와, 그 파일이 상대 경로로
 * import 하는 파일을 따라간 전체 집합. 빌드 결과와 배포 여부에 영향을 주는 스크립트다.
 */
function scriptsReachedFromPackageJson() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
  const entry = ['build', 'prebuild', 'postbuild', 'deploy', 'deploy:check']
  const seen = new Set()
  const visit = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    const src = readFileSync(join(ROOT, file), 'utf-8')
    for (const m of src.matchAll(/from\s+'(\.{1,2}\/[^']+\.mjs)'/g)) {
      visit(normalize(join(dirname(file), m[1])))
    }
  }
  for (const name of entry) {
    for (const m of (pkg.scripts[name] ?? '').matchAll(/scripts\/[\w.-]+\.mjs/g)) visit(m[0])
  }
  return [...seen]
}

describe('findDirtyPaths', () => {
  it('깨끗한 트리는 비어 있다', () => {
    expect(findDirtyPaths('')).toEqual([])
  })

  it('수정된 콘텐츠를 잡는다', () => {
    expect(findDirtyPaths(' M content/posts/backend/a.md\n')).toHaveLength(1)
  })

  it('스테이지된 소스를 잡는다', () => {
    expect(findDirtyPaths('M  src/lib/content.ts\n')).toHaveLength(1)
  })

  it('빌드 입력 아래의 미추적 파일을 잡는다', () => {
    expect(findDirtyPaths('?? src/new.ts\n?? content/posts/x/y.md\n')).toHaveLength(2)
  })

  it('워커 변경을 잡는다', () => {
    expect(findDirtyPaths(' M workers/interview/src/index.ts\n')).toHaveLength(1)
  })

  it('이름 변경은 어느 쪽 경로든 빌드 입력이면 잡는다', () => {
    expect(findDirtyPaths('R  docs/a.md -> src/a.md\n')).toHaveLength(1)
    expect(findDirtyPaths('R  src/a.ts -> docs/a.ts\n')).toHaveLength(1)
  })

  it('배포물이 아닌 파일의 변경은 막지 않는다', () => {
    const porcelain = [
      '?? .wayfinder/',
      '?? _workspace/',
      ' M .claude/rules/content.md',
      ' M WRITING.md',
      ' M scripts/import-vault-notes.mjs',
      ' M scripts/dev-all.mjs',
      ' M scripts/route-leak.test.mjs',
      ' M scripts/deploy.test.mjs',
    ].join('\n')
    expect(findDirtyPaths(porcelain)).toEqual([])
  })

  it('접두사만 닮은 이름은 잡지 않는다', () => {
    expect(findDirtyPaths('?? srcmap.txt\n?? contents.txt\n')).toEqual([])
  })

  it('패키지 설정 변경을 잡는다', () => {
    expect(findDirtyPaths(' M package.json\n M package-lock.json\n')).toHaveLength(2)
  })
})

describe('scripts/ 의 빌드 경로 스크립트', () => {
  it('postbuild 가 지우고 검사하는 스크립트의 변경을 잡는다', () => {
    expect(findDirtyPaths(' M scripts/prune-placeholder.mjs\n')).toHaveLength(1)
    expect(findDirtyPaths(' M scripts/check-draft-leak.mjs\n')).toHaveLength(1)
  })

  it('검사 스크립트가 import 하는 파일의 변경도 잡는다', () => {
    for (const f of ['route-leak', 'faq-leak', 'expression-leak']) {
      expect(findDirtyPaths(` M scripts/${f}.mjs\n`)).toHaveLength(1)
    }
  })

  it('가드 자신의 변경을 잡는다', () => {
    expect(findDirtyPaths(' M scripts/deploy.mjs\n')).toHaveLength(1)
  })

  it('미추적 스크립트 파일도 목록에 있으면 잡는다', () => {
    expect(findDirtyPaths('?? scripts/prune-placeholder.mjs\n')).toHaveLength(1)
  })

  it('배포와 무관한 스크립트와 테스트 파일은 막지 않는다', () => {
    const porcelain = [
      ' M scripts/import-vault-notes.mjs',
      ' M scripts/dev-all.mjs',
      ' M scripts/export-expressions.mjs',
      ' M scripts/expressions-plan.mjs',
      ' M scripts/route-leak.test.mjs',
      ' M scripts/deploy.test.mjs',
      '?? scripts/new-tool.mjs',
    ].join('\n')
    expect(findDirtyPaths(porcelain)).toEqual([])
  })

  it('package.json 이 build, postbuild, deploy 로 부르는 스크립트는 전부 가드 목록에 있다', () => {
    const reached = scriptsReachedFromPackageJson()
    // 추적이 비어 있으면 아래 검사가 아무것도 보지 않으므로 먼저 막는다
    expect(reached).toContain('scripts/prune-placeholder.mjs')
    expect(reached).toContain('scripts/check-draft-leak.mjs')
    expect(reached).toContain('scripts/deploy.mjs')
    for (const file of reached) {
      expect(findDirtyPaths(` M ${file}\n`), `${file} 이 BUILD_INPUT_PREFIXES 에 없다`).toHaveLength(1)
    }
  })

  it('목록의 scripts/ 항목은 실제로 있는 파일이다', () => {
    for (const p of BUILD_INPUT_PREFIXES.filter((p) => p.startsWith('scripts/'))) {
      expect(() => readFileSync(join(ROOT, p)), p).not.toThrow()
    }
  })
})

describe('배포 단계', () => {
  it('빌드, 배포, CORPUS 업로드 순서로 실행한다', () => {
    expect(DEPLOY_STEPS.map((s) => s.name)).toEqual(['build', 'deploy', 'corpus'])
  })

  it('KV 를 다루는 단계는 wrangler.deploy.toml 을 쓰고 --remote 를 붙이지 않는다 (ops.md)', () => {
    const deploy = DEPLOY_STEPS.find((s) => s.name === 'deploy')
    expect(deploy.args).toContain('wrangler.deploy.toml')
    for (const step of DEPLOY_STEPS) expect(step.args).not.toContain('--remote')
  })

  it('모든 단계가 성공하면 끝까지 실행한다', () => {
    const ran = []
    const result = runSteps(DEPLOY_STEPS, (step) => (ran.push(step.name), 0))
    expect(result).toEqual({ ok: true })
    expect(ran).toEqual(['build', 'deploy', 'corpus'])
  })

  it('빌드가 실패하면 배포와 업로드를 실행하지 않는다', () => {
    const ran = []
    const result = runSteps(DEPLOY_STEPS, (step) => (ran.push(step.name), step.name === 'build' ? 1 : 0))
    expect(result.ok).toBe(false)
    expect(ran).toEqual(['build'])
  })

  it('배포가 실패하면 업로드를 실행하지 않는다', () => {
    const ran = []
    runSteps(DEPLOY_STEPS, (step) => (ran.push(step.name), step.name === 'deploy' ? 1 : 0))
    expect(ran).toEqual(['build', 'deploy'])
  })

  it('업로드 실패는 페이지가 이미 나갔다는 것과 다시 실행하는 방법을 알린다', () => {
    const result = runSteps(DEPLOY_STEPS, (step) => (step.name === 'corpus' ? 2 : 0))
    expect(result.ok).toBe(false)
    const message = failureMessage(result.step, result.status)
    expect(message).toContain('페이지는 이미 배포됐고')
    expect(message).toContain('cd workers/interview && node scripts/upload-corpus.mjs')
  })

  it('빌드와 배포의 실패 안내에는 업로드 문구가 없다', () => {
    const build = DEPLOY_STEPS.find((s) => s.name === 'build')
    expect(failureMessage(build, 1)).not.toContain('CORPUS')
  })
})
