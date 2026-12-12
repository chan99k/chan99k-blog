#!/usr/bin/env node
// 프로젝트의 공개 저장소에서 소유자의 머지된 PR 과 커밋을 모아 스냅샷으로 쓴다 (설계 초안 3.1, 3.7, 4절).
//
//   node scripts/code-evidence/harvest.mjs <프로젝트 slug>           수집해서 content/code/ 에 쓴다
//   node scripts/code-evidence/harvest.mjs <프로젝트 slug> --check   새로 가져와 커밋된 스냅샷과 비교만 한다
//
// 소유자가 로컬에서 돌린다. 토큰은 GITHUB_TOKEN 이 있으면 그것을, 없으면 `gh auth token` 을 쓴다(로컬에만 있다).
// 빌드와 배포는 이 스크립트를 부르지 않는다. 쓴 스냅샷은 git diff 로 보고 PR 로 넣는다(그 PR 이 공개 승인이다).
// 저장소 목록은 content/projects/<slug>.mdx 의 frontmatter `codeEvidence.repos`, 제외할 PR 은 `codeEvidence.exclude` 다.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { fetchRaw, githubRequest, ownerIdOf } from './github.mjs'
import { checkSnapshot, keepCapturedAt, reasonText, seoulDay, serializeSnapshot, verifyEvidence } from './verify.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO_URL = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/

/** `https://github.com/<owner>/<name>` 을 `<owner>/<name>` 으로. 다른 모양이면 null */
export function parseRepoUrl(url) {
  const m = typeof url === 'string' ? REPO_URL.exec(url.trim()) : null
  return m ? `${m[1]}/${m[2]}` : null
}

/** 스냅샷 파일 이름. 저장소마다 따로 둔다(3.4) */
export const snapshotFileName = (fullName) => `${fullName.replace('/', '--')}.snapshot.json`

/**
 * 프로젝트 파일의 frontmatter 에서 코드 근거 설정을 읽는다.
 * { draft, repos: ["owner/name"], exclude: [...] }. 저장소 주소가 틀리면 던진다(조용히 빼지 않는다)
 */
export function readCodeEvidence(source) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)
  if (!m) throw new Error('frontmatter 가 없습니다')
  const front = yaml.load(m[1]) ?? {}
  const ce = front.codeEvidence ?? {}
  const repos = (ce.repos ?? []).map((url) => {
    const name = parseRepoUrl(url)
    if (!name) throw new Error(`codeEvidence.repos 의 주소가 GitHub 저장소 주소가 아닙니다: ${url}`)
    return name
  })
  const exclude = ce.exclude ?? []
  if (!Array.isArray(exclude) || exclude.some((e) => typeof e !== 'string')) {
    throw new Error('codeEvidence.exclude 는 문자열 목록이어야 합니다(예: beadv4_4_Team201_BE#12)')
  }
  return { draft: front.draft !== false, repos, exclude }
}

function tokenOf() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
  } catch {
    throw new Error('GitHub 토큰이 없습니다. GITHUB_TOKEN 을 두거나 `gh auth login` 을 하세요')
  }
}

function printRejected(fullName, rejected) {
  if (!rejected.length) return
  const counts = new Map()
  for (const r of rejected) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1)
  console.log(`  ${fullName}: 넣지 않은 것 ${rejected.length}건 (${[...counts].map(([r, n]) => `${reasonText(r)} ${n}`).join(', ')})`)
}

async function main(argv) {
  const args = argv.filter((a) => !a.startsWith('--'))
  const check = argv.includes('--check')
  const unknown = argv.filter((a) => a.startsWith('--') && a !== '--check')
  if (args.length !== 1 || unknown.length) {
    console.error('사용법: node scripts/code-evidence/harvest.mjs <프로젝트 slug> [--check]')
    return 2
  }
  const projectFile = join(ROOT, 'content', 'projects', `${args[0]}.mdx`)
  if (!existsSync(projectFile)) {
    console.error(`프로젝트 파일이 없습니다: content/projects/${args[0]}.mdx`)
    return 2
  }
  const { draft, repos, exclude } = readCodeEvidence(readFileSync(projectFile, 'utf8'))
  if (!repos.length) {
    console.error('codeEvidence.repos 가 비어 있습니다')
    return 2
  }
  if (draft) console.log('알림: draft 프로젝트입니다. 스냅샷을 써도 프로젝트를 공개하기 전에는 근거 자료에 들어가지 않습니다')

  const request = githubRequest(tokenOf())
  const ownerId = await ownerIdOf(request)
  const today = seoulDay(new Date().toISOString())
  const codeDir = join(ROOT, 'content', 'code')
  let failed = false

  for (const fullName of repos) {
    const file = join(codeDir, snapshotFileName(fullName))
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
    const raw = await fetchRaw(request, fullName, { ownerId, exclude })
    const { snapshot, rejected } = raw ? verifyEvidence(raw, { ownerId, exclude, capturedAt: today }) : { snapshot: null, rejected: [] }

    if (check) {
      if (!committed) {
        console.log(`  ${fullName}: 커밋된 스냅샷이 없습니다`)
        continue
      }
      const { failures, warnings, added } = checkSnapshot(committed, snapshot)
      for (const f of failures) console.log(`  실패 ${fullName}${f.pull ? `#${f.pull}` : ''}: ${f.reason === 'repo_unavailable' ? '저장소를 열 수 없거나 비공개' : 'PR 이 열리지 않거나 근거 조건을 벗어남'}`)
      for (const w of warnings) console.log(`  경고 ${fullName}#${w.pull}: GitHub 의 내용이 스냅샷과 다름(스냅샷이 근거다. 다시 수집할지 정한다)`)
      if (added.length) console.log(`  ${fullName}: 스냅샷에 없는 새 근거 PR ${added.map((n) => `#${n}`).join(' ')}`)
      if (!failures.length && !warnings.length) console.log(`  ${fullName}: 이상 없음 (PR ${committed.pulls.length}건)`)
      if (failures.length) failed = true
      continue
    }

    if (!snapshot) {
      console.log(`  ${fullName}: 열 수 없거나 비공개라 쓰지 않습니다${committed ? '. 커밋된 스냅샷은 그대로 두었습니다. codeEvidence.repos 에서 빼는 것을 검토하세요' : ''}`)
      failed = true
      continue
    }
    printRejected(fullName, rejected)
    const next = keepCapturedAt(committed, snapshot)
    const text = serializeSnapshot(next)
    if (committed && serializeSnapshot(committed) === text) {
      console.log(`  ${fullName}: 바뀐 것 없음 (PR ${next.pulls.length}건)`)
      continue
    }
    mkdirSync(codeDir, { recursive: true })
    writeFileSync(file, text)
    console.log(`  ${fullName}: content/code/${snapshotFileName(fullName)} 에 PR ${next.pulls.length}건을 썼습니다`)
  }
  if (!check) console.log('git diff 로 내용을 확인하고 PR 로 넣으세요. 머지가 공개 승인입니다')
  return failed ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exit(1)
    },
  )
}
