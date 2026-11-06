#!/usr/bin/env node
/**
 * 배포 가드 + 배포 — `npm run deploy`.
 *
 * 배경: 배포(wrangler deploy)는 커밋이 아니라 워킹트리를 그대로 내보낸다(git.md, ADR-034).
 * 커밋하지 않은 실험이 라이브에 올라가는 것이 이 구조의 실패 모드라서, 빌드 입력이
 * 깨끗하지 않으면 여기서 멈춘다.
 *
 * 사용:
 *   npm run deploy            가드 -> npm run build -> wrangler deploy
 *   node scripts/deploy.mjs --check   가드만 돌린다 (빌드, 배포 없음)
 *
 * 가드는 빌드 입력(BUILD_INPUT_PREFIXES) 아래의 변경만 본다. 규칙 문서나 지도 같은
 * 배포물이 아닌 파일의 변경은 막지 않는다. 미추적 파일도 빌드 입력 아래면 막는다.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** 이 경로 아래(또는 같은 이름)의 변경이 라이브 산출물에 영향을 준다 */
export const BUILD_INPUT_PREFIXES = [
  'src/',
  'content/',
  'public/',
  'workers/',
  'velite.config.ts',
  'next.config.ts',
  'package.json',
  'package-lock.json',
]

/**
 * `git status --porcelain` 출력에서 빌드 입력을 건드린 항목의 경로를 뽑는다.
 * 이름 변경(`R  a -> b`)은 양쪽 경로를 모두 검사한다.
 */
export function findDirtyPaths(porcelain) {
  const dirty = []
  for (const line of porcelain.split('\n')) {
    if (line.length < 4) continue
    const paths = line.slice(3).split(' -> ').map((p) => p.replace(/^"|"$/g, ''))
    if (paths.some((p) => BUILD_INPUT_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix)))) {
      dirty.push(line)
    }
  }
  return dirty
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...options })
  if (result.status !== 0) {
    console.error(`\n실패: ${cmd} ${args.join(' ')} (exit ${result.status ?? 'signal'})`)
    process.exit(result.status ?? 1)
  }
}

function main() {
  const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf-8' })
  if (status.status !== 0) {
    console.error('git status 를 읽지 못했습니다. 배포하지 않습니다.')
    process.exit(2)
  }
  const dirty = findDirtyPaths(status.stdout)
  if (dirty.length > 0) {
    console.error('빌드 입력에 커밋되지 않은 변경이 있어 배포하지 않습니다:\n')
    for (const line of dirty) console.error(`  ${line}`)
    console.error('\n커밋하거나 되돌린 뒤 다시 실행하세요. (git.md: 배포는 워킹트리를 그대로 내보낸다)')
    process.exit(1)
  }
  if (process.argv.includes('--check')) {
    console.log('가드 통과: 빌드 입력이 깨끗합니다. (--check 이므로 빌드, 배포는 하지 않음)')
    return
  }
  run('npm', ['run', 'build'])
  run('npx', ['wrangler', 'deploy', '-c', 'wrangler.deploy.toml'], { cwd: 'workers/interview' })
  console.log(
    '\n배포 완료. 글의 발행 상태(published, preview, draft)를 바꿨다면 ' +
      '`cd workers/interview && node scripts/upload-corpus.mjs` 도 실행한다 (CORPUS KV 는 deploy 로 갱신되지 않는다).',
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
