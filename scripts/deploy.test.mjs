import { describe, it, expect } from 'vitest'
import { findDirtyPaths, DEPLOY_STEPS, runSteps, failureMessage } from './deploy.mjs'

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
      ' M scripts/deploy.mjs',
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
