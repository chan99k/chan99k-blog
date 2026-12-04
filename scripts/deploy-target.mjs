#!/usr/bin/env node
/**
 * GitHub Actions 배포의 대상 커밋을 정한다(ADR-048, C9K-474).
 *
 * 입력이 비면 origin/main 헤드를 배포한다. 커밋을 주면 롤백용으로 보고, origin/main 의 조상(헤드 포함)인
 * 커밋만 허용한다. PR 브랜치나 포크의 커밋, main 에서 지워진 커밋은 배포하지 않는다.
 *
 * 사용 (워크플로의 resolve 잡, main 을 fetch-depth 0 으로 받은 체크아웃에서):
 *   node scripts/deploy-target.mjs "<sha 또는 빈 문자열>"
 * 성공하면 전체 sha 를 출력하고, GITHUB_OUTPUT 이 있으면 `sha=<전체 sha>` 와 `rollback=<true|false>` 를 쓴다.
 */
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const MAIN_REF = 'refs/remotes/origin/main'
const SHA = /^[0-9a-f]{7,40}$/

/**
 * git(args) 는 `{ status, stdout }` 을 돌려준다(spawnSync 와 같은 모양). 테스트가 가짜 git 을 넣는다.
 * @returns {{ok: true, sha: string, head: string, rollback: boolean} | {ok: false, reason: string}}
 */
export function resolveDeployTarget(input, git) {
  const head = git(['rev-parse', '--verify', '--quiet', `${MAIN_REF}^{commit}`])
  if (head.status !== 0) return { ok: false, reason: 'origin/main 을 찾지 못했다. main 을 fetch-depth 0 으로 체크아웃했는지 확인하세요' }
  const headSha = head.stdout.trim()
  const wanted = (input ?? '').trim().toLowerCase()
  if (wanted === '') return { ok: true, sha: headSha, head: headSha, rollback: false }
  // 브랜치 이름, HEAD~1 같은 식은 받지 않는다. 무엇이 나갔는지 기록에 sha 로만 남긴다.
  if (!SHA.test(wanted)) return { ok: false, reason: '커밋은 16진수 sha(7~40자)로만 받는다' }
  const resolved = git(['rev-parse', '--verify', '--quiet', `${wanted}^{commit}`])
  if (resolved.status !== 0) return { ok: false, reason: `커밋 ${wanted} 를 찾지 못했다 (짧은 sha 가 모호하거나 없는 커밋)` }
  const sha = resolved.stdout.trim()
  const ancestor = git(['merge-base', '--is-ancestor', sha, MAIN_REF])
  if (ancestor.status === 1) return { ok: false, reason: `커밋 ${sha} 는 origin/main 의 조상이 아니다. main 에 들어간 커밋만 배포한다` }
  if (ancestor.status !== 0) return { ok: false, reason: `커밋 ${sha} 와 origin/main 의 관계를 확인하지 못했다` }
  return { ok: true, sha, head: headSha, rollback: sha !== headSha }
}

function execGit(args) {
  const r = spawnSync('git', args, { encoding: 'utf-8' })
  return { status: r.status, stdout: r.stdout ?? '' }
}

function main() {
  const r = resolveDeployTarget(process.argv[2] ?? '', execGit)
  if (!r.ok) {
    console.error(`배포 대상을 정하지 못했습니다: ${r.reason}`)
    process.exit(1)
  }
  console.log(r.rollback ? `배포 대상: ${r.sha} (롤백, origin/main 헤드는 ${r.head})` : `배포 대상: ${r.sha} (origin/main 헤드)`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sha=${r.sha}\nrollback=${r.rollback}\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
