import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveDeployTarget, MAIN_REF } from './deploy-target.mjs'

const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)

/** 가짜 git: rev-parse 와 merge-base 결과를 지정한다 */
function fakeGit({ head = HEAD, commits = { [HEAD]: HEAD, [OLD]: OLD }, ancestors = [HEAD, OLD], mergeBaseStatus } = {}) {
  const calls = []
  const git = (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'rev-parse') {
      const ref = args.at(-1).replace(/\^\{commit\}$/, '')
      if (ref === MAIN_REF) return head ? { status: 0, stdout: `${head}\n` } : { status: 1, stdout: '' }
      const hit = Object.keys(commits).filter((c) => c.startsWith(ref))
      return hit.length === 1 ? { status: 0, stdout: `${commits[hit[0]]}\n` } : { status: 1, stdout: '' }
    }
    if (args[0] === 'merge-base') {
      if (mergeBaseStatus !== undefined) return { status: mergeBaseStatus, stdout: '' }
      return { status: ancestors.includes(args[2]) ? 0 : 1, stdout: '' }
    }
    throw new Error(`예상하지 못한 git 호출: ${args.join(' ')}`)
  }
  return { git, calls }
}

describe('resolveDeployTarget', () => {
  it('입력이 비면 origin/main 헤드를 고르고 조상 검사는 하지 않는다', () => {
    const { git, calls } = fakeGit()
    expect(resolveDeployTarget('', git)).toEqual({ ok: true, sha: HEAD, head: HEAD, rollback: false })
    expect(resolveDeployTarget('  ', git).sha).toBe(HEAD)
    expect(resolveDeployTarget(undefined, git).sha).toBe(HEAD)
    expect(calls.some((c) => c.startsWith('merge-base'))).toBe(false)
  })

  it('main 의 조상인 이전 커밋은 롤백으로 허용한다 (짧은 sha, 대문자 포함)', () => {
    const { git } = fakeGit()
    expect(resolveDeployTarget('BBBBBBB', git)).toEqual({ ok: true, sha: OLD, head: HEAD, rollback: true })
  })

  it('헤드 sha 를 직접 넣으면 롤백이 아니다', () => {
    expect(resolveDeployTarget(HEAD, fakeGit().git).rollback).toBe(false)
  })

  it('main 의 조상이 아닌 커밋은 거부한다', () => {
    const r = resolveDeployTarget(OLD, fakeGit({ ancestors: [HEAD] }).git)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/조상이 아니다/)
  })

  it('조상 검사 자체가 실패하면 거부한다', () => {
    const r = resolveDeployTarget(OLD, fakeGit({ mergeBaseStatus: 128 }).git)
    expect(r.ok).toBe(false)
  })

  it('없는 커밋은 거부한다', () => {
    expect(resolveDeployTarget('c'.repeat(40), fakeGit().git).ok).toBe(false)
  })

  it('sha 가 아닌 입력(브랜치, 식, 짧은 값)은 git 을 부르기 전에 거부한다', () => {
    for (const bad of ['main', 'HEAD~1', 'abc', 'origin/main', 'aaaaaaa; rm -rf /', `${'a'.repeat(41)}`]) {
      const { git, calls } = fakeGit()
      const r = resolveDeployTarget(bad, git)
      expect(r.ok, bad).toBe(false)
      expect(calls.filter((c) => !c.includes(MAIN_REF))).toEqual([])
    }
  })

  it('origin/main 이 없으면 거부한다', () => {
    const r = resolveDeployTarget('', fakeGit({ head: null }).git)
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/origin\/main/)
  })

  it('임시 저장소에서 실제 git 으로 조상과 갈래 커밋을 구분한다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-target-'))
    const run = (...args) => {
      const r = spawnSync('git', args, { cwd: dir, encoding: 'utf-8' })
      if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
      return r.stdout.trim()
    }
    const git = (args) => {
      const r = spawnSync('git', args, { cwd: dir, encoding: 'utf-8' })
      return { status: r.status, stdout: r.stdout ?? '' }
    }
    try {
      run('init', '-q', '-b', 'main')
      run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'one')
      const first = run('rev-parse', 'HEAD')
      run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'two')
      const second = run('rev-parse', 'HEAD')
      run('update-ref', MAIN_REF, second)
      run('checkout', '-q', '-b', 'side', first)
      run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'side')
      const side = run('rev-parse', 'HEAD')

      expect(resolveDeployTarget('', git)).toMatchObject({ ok: true, sha: second, rollback: false })
      expect(resolveDeployTarget(first.slice(0, 10), git)).toMatchObject({ ok: true, sha: first, rollback: true })
      expect(resolveDeployTarget(side, git).ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
