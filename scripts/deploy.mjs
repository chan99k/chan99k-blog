#!/usr/bin/env node
/**
 * 배포 가드 + 배포 — `npm run deploy`.
 *
 * 배경: 배포(wrangler deploy)는 커밋이 아니라 워킹트리를 그대로 내보낸다(git.md, ADR-034).
 * 커밋하지 않은 실험이 라이브에 올라가는 것이 이 구조의 실패 모드라서, 빌드 입력이
 * 깨끗하지 않으면 여기서 멈춘다.
 *
 * 사용:
 *   npm run deploy            가드 -> npm run build -> wrangler deploy -> CORPUS KV 업로드
 *   node scripts/deploy.mjs --check   가드만 돌린다 (빌드, 배포 없음). 원격 동기 검사도 같이 한다
 *   npm run deploy -- --allow-unsynced   원격 동기 검사를 건너뛴다 (의도적으로 다른 커밋을 내보낼 때만)
 *   node scripts/deploy.mjs --ci-build    GitHub Actions 배포 워크플로의 build 잡 전용(ADR-048, C9K-493). 아래 "CI 모드" 참고
 *   node scripts/deploy.mjs --ci-deploy   같은 워크플로의 deploy 잡 전용. build 잡이 넘긴 out/, .velite 로 배포만 한다
 *   node scripts/deploy.mjs --ci-deploy --corpus-only   CORPUS KV 업로드만 다시 한다 (build 잡의 .velite 를 쓴다)
 *   node scripts/deploy.mjs --corpus-only   로컬에서 CORPUS KV 업로드만 다시 한다 (velite 빌드 뒤 업로드)
 *
 * CI 모드: 배포의 기본 경로는 소유자가 Actions 에서 실행하는 `.github/workflows/deploy.yml` 이고,
 * 로컬 `npm run deploy` 는 비상용이다. 워크플로는 커밋된 체크아웃을 받으므로 원격 동기 검사 대신
 * scripts/deploy-target.mjs 가 대상 커밋이 origin/main 의 조상인지 먼저 본다(롤백은 일부러 헤드가 아니다).
 * 그래서 CI 모드는 원격 동기 검사만 건너뛰고, 미커밋 검사는 그대로 둔다(워크플로 단계가 빌드 입력을
 * 고쳤다면 잡힌다). GITHUB_ACTIONS=true 가 아니면 CI 모드를 거부한다: 로컬에서 동기 검사를 우회하는 길이 되면 안 된다.
 *
 * 2026-12-06(C9K-493) 부터 CI 모드는 두 잡으로 나뉜다. 예전 --ci 는 environment production 안에서 빌드까지 해서,
 * 빌드 단계의 프로세스가 부모 환경(/proc/$PPID/environ)으로 토큰을 읽을 틈이 남았다(stepEnv 는 자식 env 만 지운다).
 * - --ci-build: 시크릿이 없는 build 잡에서 미커밋 검사 -> npm run build -> 빌드한 커밋 sha 를 BUILD_STAMP_FILE 에 쓴다.
 *   워크플로가 out/, .velite, BUILD_STAMP_FILE 을 artifact 로 올린다
 * - --ci-deploy: environment production 의 deploy 잡에서 미커밋 검사 -> artifact 확인(checkBuildArtifact) ->
 *   wrangler deploy -> CORPUS KV. npm run build 를 다시 하지 않는다. 워크플로가 artifact digest 를 먼저 맞춰 본다
 * 단계 정의와 실패 안내는 로컬과 같은 DEPLOY_STEPS, failureMessage 를 쓴다.
 * 로컬 npm run deploy 는 한 프로세스가 빌드부터 업로드까지 이어서 돌므로, 빌드처럼 토큰이 필요 없는 단계는
 * 자격 env 를 지운 env 로 실행한다(C9K-486, stepEnv).
 *
 * 가드는 빌드 입력(BUILD_INPUT_PREFIXES) 아래의 변경만 본다. 규칙 문서나 지도 같은
 * 배포물이 아닌 파일, 배포와 무관한 스크립트와 *.test.mjs 의 변경은 막지 않는다. 미추적 파일도 빌드 입력 아래면 막는다.
 *
 * 배포 뒤에는 CORPUS KV 업로드를 이어서 실행한다(ADR-045 결정 2). 페이지와 면접관, 채팅의
 * 근거 자료가 따로 갱신되면 draft 로 내린 글이 자료에 남는다(2026-12-01 에 실제로 2편).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** 이 경로 아래(또는 같은 이름)의 변경이 라이브 산출물에 영향을 준다 */
export const BUILD_INPUT_PREFIXES = [
  'src/',
  'content/',
  'public/',
  'workers/',
  // scripts/ 는 통째로 넣지 않는다. 가져오기 도구처럼 배포와 무관한 스크립트를 고치는 중에도
  // 배포가 막히기 때문이다. package.json 의 build, postbuild, deploy 가 부르는 파일과 그 파일이
  // import 하는 파일만 적는다. 새 스크립트가 빌드에 끼어들면 deploy.test.mjs 가 목록 누락을 잡는다.
  // 한계: predeploy 훅은 npm 이 이 파일보다 먼저 실행하므로 가드가 보호할 수 없다. 테스트가 predeploy 의
  // 존재 자체를 실패로 잡는다.
  'scripts/deploy.mjs',
  'scripts/prune-placeholder.mjs',
  'scripts/check-draft-leak.mjs',
  'scripts/route-leak.mjs',
  'scripts/faq-leak.mjs',
  'scripts/expression-leak.mjs',
  'scripts/scene-leak.mjs',
  'scripts/asset-leak.mjs',
  // GitHub Actions 배포(.github/workflows/deploy.yml, ADR-048)가 부르는 스크립트. 대상 커밋을 고르고
  // wrangler.deploy.toml 을 만든다. 로컬 npm run deploy 는 부르지 않지만 배포 경로라서 같은 목록에 둔다.
  // deploy.test.mjs 가 워크플로의 node 호출을 따라가 누락을 잡는다.
  'scripts/deploy-target.mjs',
  'scripts/render-wrangler-config.mjs',
  // 루트의 빌드 설정과 배포 입력. 렌더링(mdx-components), 모듈 해석(tsconfig paths), Tailwind
  // 빌드(postcss)를 바꾸고, SOUL.md 는 upload-corpus.mjs 가 CORPUS KV 의 persona:default 로 올린다.
  // eslint, vitest 설정은 산출물과 배포물을 바꾸지 않아 넣지 않는다.
  'mdx-components.tsx',
  'tsconfig.json',
  'postcss.config.mjs',
  'SOUL.md',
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

const FETCH_REFSPEC = '+refs/heads/main:refs/remotes/origin/main'

/** 원격 동기 검사를 건너뛰는 플래그. 건너뛴 사실은 출력에 남긴다. */
export const ALLOW_UNSYNCED_FLAG = '--allow-unsynced'

/**
 * 로컬 HEAD 와 origin/main 의 관계를 본다(C9K-462). 2026-12-03 에 로컬 main 이 원격보다 30커밋
 * 뒤처진 채 배포해 옛 코드가 라이브에 나갔다. 미커밋 검사만으로는 커밋된 상태가 원격과 같은지 모른다.
 * git 호출을 주입받아 테스트가 실제 원격 없이 각 경우를 검사한다.
 * git(args) 는 `{ status, stdout }` 을 돌려준다(spawnSync 와 같은 모양).
 * - synced: 같은 커밋
 * - behind: 원격에 로컬에 없는 커밋만 있다 (git pull --ff-only)
 * - diverged: 양쪽에 서로 없는 커밋이 있다
 * - ahead: 로컬에만 push 안 한 커밋이 있다. 막는다: 라이브가 원격 어디에도 없는 코드가 되고,
 *   다른 기기나 세션에서 배포하면 그 변경이 조용히 사라진다. 의도했다면 push 하거나 우회 플래그를 쓴다.
 * - error: fetch 나 비교가 실패했다. 기본은 막는다.
 * @returns {{state: 'synced'|'behind'|'ahead'|'diverged'|'error', ahead?: number, behind?: number, reason?: string}}
 */
export function checkRemoteSync(git) {
  // refspec 을 명시한다. 없으면 remote.origin.fetch 가 기본값일 때만 origin/main 이 갱신되어 낡은 ref 와 비교한다.
  const fetched = git(['fetch', 'origin', FETCH_REFSPEC])
  if (fetched.status !== 0) {
    return { state: 'error', reason: `git fetch origin main 실패 (exit ${fetched.status ?? 'signal'}). 네트워크나 인증을 확인하세요${fetched.stderr?.trim() ? `\n  git: ${fetched.stderr.trim()}` : ''}` }
  }
  const counts = git(['rev-list', '--left-right', '--count', 'HEAD...origin/main'])
  const m = counts.status === 0 ? /^(\d+)\s+(\d+)\s*$/.exec(counts.stdout ?? '') : null
  if (!m) return { state: 'error', reason: 'HEAD 와 origin/main 을 비교하지 못했습니다 (git rev-list 실패)' }
  const ahead = Number(m[1])
  const behind = Number(m[2])
  const state = ahead === 0 && behind === 0 ? 'synced' : behind === 0 ? 'ahead' : ahead === 0 ? 'behind' : 'diverged'
  return { state, ahead, behind }
}

/** 동기 검사 결과를 사람이 읽는 안내문으로. synced 면 null. */
export function syncMessage(result) {
  const bypass = `의도적으로 다른 커밋을 내보낼 때만: npm run deploy -- ${ALLOW_UNSYNCED_FLAG}`
  switch (result.state) {
    case 'synced':
      return null
    case 'behind':
      return [`로컬이 origin/main 보다 ${result.behind}커밋 뒤처져 있어 배포하지 않습니다 (옛 코드가 나갑니다).`, '', '  git pull --ff-only origin main', '', bypass].join('\n')
    case 'diverged':
      return [`로컬과 origin/main 이 갈라졌습니다 (로컬 +${result.ahead}, 원격 +${result.behind}). 배포하지 않습니다.`, '', '  git pull --ff-only origin main   (실패하면 먼저 로컬 커밋을 정리하세요)', '', bypass].join('\n')
    case 'ahead':
      return [`로컬에 push 하지 않은 커밋이 ${result.ahead}개 있어 배포하지 않습니다 (원격에 없는 코드가 라이브에 나갑니다).`, '', '  브랜치를 push 해 PR 로 머지한 뒤 git pull --ff-only origin main (git.md)', '', bypass].join('\n')
    default:
      return [`원격 동기 상태를 확인하지 못해 배포하지 않습니다: ${result.reason}`, '', bypass].join('\n')
  }
}

/**
 * 가드를 통과한 뒤 실행하는 단계. 순서가 계약이다: 빌드가 .velite 를 만들어야 업로드가
 * 발행글 목록을 읽을 수 있고, 업로드는 페이지가 나간 뒤에 실행한다.
 * afterLive 는 "이 단계가 실패해도 페이지는 이미 라이브에 나가 있다"는 표시다.
 * cloudflare 는 "이 단계는 Cloudflare 자격 env 를 받는다"는 허용 표시다(C9K-486). 없으면
 * stepEnv 가 자격 env 를 지운 env 로 실행한다. 새 단계는 기본으로 토큰을 받지 못한다.
 */
export const DEPLOY_STEPS = [
  { name: 'build', cmd: 'npm', args: ['run', 'build'] },
  {
    name: 'deploy',
    cmd: 'npx',
    args: ['wrangler', 'deploy', '-c', 'wrangler.deploy.toml'],
    cwd: 'workers/interview',
    cloudflare: true,
  },
  {
    name: 'corpus',
    cmd: 'node',
    args: ['scripts/upload-corpus.mjs'],
    cwd: 'workers/interview',
    afterLive: true,
    cloudflare: true,
  },
]

/**
 * Cloudflare 자격으로 보는 env 이름(C9K-486). wrangler 가 읽는 CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID,
 * CLOUDFLARE_API_KEY, CLOUDFLARE_EMAIL 과 예전 이름 CF_* 를 접두사로 한꺼번에 잡는다.
 * 로컬 npm run deploy 는 한 프로세스가 빌드부터 업로드까지 이어서 돌아서, 지우지 않으면
 * velite, next build, check-draft-leak 과 그 전이 npm 의존성이 토큰을 읽을 수 있다.
 * Actions 배포는 C9K-493 부터 빌드를 시크릿 없는 build 잡에서 하므로 토큰이 빌드와 같은 잡에 없다.
 */
export const CLOUDFLARE_ENV_PATTERN = /^(CLOUDFLARE|CF)_/

/**
 * 단계에 넘길 env. cloudflare 허용 표시가 있는 단계만 받은 env 를 그대로 쓰고, 나머지는
 * Cloudflare 자격 env 를 뺀 사본을 쓴다. 로컬 npm run deploy 는 보통 wrangler 로그인(OAuth)을
 * 쓰고 자격 env 가 없어서 결과가 같다. 넣어 두었더라도 wrangler 단계에는 그대로 간다.
 */
export function stepEnv(step, env) {
  if (step.cloudflare) return env
  return Object.fromEntries(Object.entries(env).filter(([key]) => !CLOUDFLARE_ENV_PATTERN.test(key)))
}

/** 예전 CI 플래그. 빌드와 배포를 한 잡에서 하던 때의 것이라 이제 거부한다(C9K-493). */
export const LEGACY_CI_FLAG = '--ci'
/** build 잡(시크릿 없음): 미커밋 검사 -> npm run build -> BUILD_STAMP_FILE. 원격 동기 검사 대신 deploy-target.mjs 를 믿는다. */
export const CI_BUILD_FLAG = '--ci-build'
/** deploy 잡(environment production): 미커밋 검사 -> artifact 확인 -> wrangler deploy -> CORPUS KV. 빌드하지 않는다. */
export const CI_DEPLOY_FLAG = '--ci-deploy'
/** CORPUS KV 업로드만 다시 한다. 업로드는 .velite 를 읽으므로 로컬은 velite 빌드를 먼저 하고, CI 는 artifact 의 것을 쓴다. */
export const CORPUS_ONLY_FLAG = '--corpus-only'

/** build 잡이 빌드한 커밋 sha 를 적는 파일. artifact 에 함께 실어 deploy 잡이 맞춰 본다. gitignore 대상이다 */
export const BUILD_STAMP_FILE = '.build-sha'
/** build 잡이 넘기고 deploy 잡이 쓰는 빌드 산출물. out/ 은 wrangler 의 assets, .velite 는 CORPUS 업로드가 읽는다 */
export const BUILD_OUTPUT_DIRS = ['out', '.velite']

/** 로컬 --corpus-only 의 단계. next build 와 wrangler deploy 는 하지 않는다. */
export const CORPUS_ONLY_STEPS = [
  { name: 'velite', cmd: 'npx', args: ['velite', 'build', '--strict'] },
  DEPLOY_STEPS.find((s) => s.name === 'corpus'),
]
/** --ci-build 의 단계. Cloudflare 단계는 없다 */
export const CI_BUILD_STEPS = DEPLOY_STEPS.filter((s) => !s.cloudflare)
/** --ci-deploy 의 단계. 빌드는 build 잡이 이미 했다 */
export const CI_DEPLOY_STEPS = DEPLOY_STEPS.filter((s) => s.cloudflare)
/** --ci-deploy --corpus-only 의 단계 */
export const CI_CORPUS_ONLY_STEPS = DEPLOY_STEPS.filter((s) => s.name === 'corpus')

/**
 * 플래그와 환경으로 실행 모드를 정한다. 잘못된 조합은 error 를 담아 돌려준다.
 * @returns {{ci: boolean, ciBuild: boolean, ciDeploy: boolean, corpusOnly: boolean, check: boolean, skipSync: boolean, steps: object[], error?: string}}
 */
export function parseMode(argv, env) {
  const ciBuild = argv.includes(CI_BUILD_FLAG)
  const ciDeploy = argv.includes(CI_DEPLOY_FLAG)
  const ci = ciBuild || ciDeploy
  const corpusOnly = argv.includes(CORPUS_ONLY_FLAG)
  const check = argv.includes('--check')
  const steps = ciBuild ? CI_BUILD_STEPS
    : ciDeploy ? (corpusOnly ? CI_CORPUS_ONLY_STEPS : CI_DEPLOY_STEPS)
      : corpusOnly ? CORPUS_ONLY_STEPS : DEPLOY_STEPS
  const mode = { ci, ciBuild, ciDeploy, corpusOnly, check, skipSync: ci || argv.includes(ALLOW_UNSYNCED_FLAG), steps }
  if (argv.includes(LEGACY_CI_FLAG)) {
    return { ...mode, error: `${LEGACY_CI_FLAG} 는 없어졌습니다(C9K-493). 워크플로는 ${CI_BUILD_FLAG} 와 ${CI_DEPLOY_FLAG} 를 나눠 부릅니다. 로컬에서는 npm run deploy 를 쓰세요` }
  }
  if (ciBuild && ciDeploy) return { ...mode, error: `${CI_BUILD_FLAG} 와 ${CI_DEPLOY_FLAG} 는 함께 쓰지 않습니다` }
  if (ci && env.GITHUB_ACTIONS !== 'true') {
    return { ...mode, error: `${ciBuild ? CI_BUILD_FLAG : CI_DEPLOY_FLAG} 는 GitHub Actions 배포 워크플로 전용입니다. 로컬에서는 npm run deploy 를 쓰세요` }
  }
  if (ciBuild && corpusOnly) return { ...mode, error: `${CI_BUILD_FLAG} 와 ${CORPUS_ONLY_FLAG} 는 함께 쓰지 않습니다 (build 잡은 언제나 전체 빌드를 한다)` }
  if (ci && check) return { ...mode, error: 'CI 모드와 --check 는 함께 쓰지 않습니다. 가드만 볼 때는 npm run deploy:check 를 쓰세요' }
  if (corpusOnly && check) return { ...mode, error: `${CORPUS_ONLY_FLAG} 와 --check 는 함께 쓰지 않습니다` }
  return mode
}

/**
 * deploy 잡이 받은 빌드 산출물을 확인한다(C9K-493). 다른 커밋의 빌드나 반쯤 풀린 artifact 로 배포하지 않게,
 * 산출물 디렉터리가 모두 있고 BUILD_STAMP_FILE 의 sha 가 체크아웃(HEAD)과 워크플로가 고른 sha(expectedSha)와 같은지 본다.
 * 파일 접근은 주입받아 테스트가 실제 산출물 없이 각 경우를 검사한다.
 * @param {{isDir: (p: string) => boolean, readStamp: () => string | null, head: string | null, expectedSha: string | undefined}} io
 * @returns {string | null} 문제가 있으면 안내문, 없으면 null
 */
export function checkBuildArtifact({ isDir, readStamp, head, expectedSha }) {
  const missing = BUILD_OUTPUT_DIRS.filter((d) => !isDir(d))
  if (missing.length > 0) return `build 잡의 산출물이 없습니다: ${missing.join(', ')}. artifact 를 받아 풀었는지 확인하세요`
  const stamp = readStamp()?.trim()
  if (!stamp) return `${BUILD_STAMP_FILE} 가 없거나 비었습니다. build 잡이 ${CI_BUILD_FLAG} 로 빌드했는지 확인하세요`
  if (!expectedSha) return '배포할 sha(DEPLOY_SHA)를 받지 못했습니다. 워크플로가 resolve 잡의 sha 를 넘겨야 합니다'
  if (stamp !== expectedSha) return `빌드한 커밋(${stamp})이 배포할 커밋(${expectedSha})과 다릅니다. 배포하지 않습니다`
  if (head !== expectedSha) return `체크아웃(${head ?? '알 수 없음'})이 배포할 커밋(${expectedSha})과 다릅니다. 배포하지 않습니다`
  return null
}

/**
 * 실패한 단계에 맞는 안내문. 업로드 실패는 "배포 실패"로 읽히면 안 된다.
 * ci 면 다시 실행하는 방법을 워크플로 입력(corpus_only)으로 알린다.
 */
export function failureMessage(step, status, { ci = false } = {}) {
  const head = `실패: ${step.cmd} ${step.args.join(' ')} (exit ${status ?? 'signal'})`
  if (!step.afterLive) return head
  return [
    head,
    '',
    '페이지는 이미 배포됐고 CORPUS KV 업로드만 실패했습니다.',
    '지금 면접관과 채팅의 근거 자료는 이전 상태입니다. draft 로 내린 글이 남아 있을 수 있습니다.',
    ci
      ? '다시 실행: Actions 의 deploy 워크플로를 같은 커밋(sha)으로, corpus_only 를 켜서 실행하세요'
      : `다시 실행: cd ${step.cwd} && ${step.cmd} ${step.args.join(' ')}`,
  ].join('\n')
}

/**
 * 단계를 순서대로 실행하고 처음 실패한 단계에서 멈춘다.
 * exec 를 주입받아 테스트가 실제 명령 없이 순서와 실패 처리를 검사한다.
 * @returns {{ok: true} | {ok: false, step: object, status: number | null}}
 */
export function runSteps(steps, exec) {
  for (const step of steps) {
    const status = exec(step)
    if (status !== 0) return { ok: false, step, status }
  }
  return { ok: true }
}

/** 단계 하나를 실행하고 종료 코드를 돌려준다. env 는 stepEnv 로 거른 뒤 넘긴다. */
export function execStep(step, env = process.env) {
  return spawnSync(step.cmd, step.args, { stdio: 'inherit', cwd: step.cwd, env: stepEnv(step, env) }).status
}

function gitHead() {
  const r = execGit(['rev-parse', 'HEAD'])
  return r.status === 0 ? r.stdout.trim() : null
}

function execGit(args) {
  const r = spawnSync('git', args, { encoding: 'utf-8' })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

function main() {
  const mode = parseMode(process.argv, process.env)
  if (mode.error) {
    console.error(mode.error)
    process.exit(2)
  }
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
  const skipSync = mode.skipSync
  if (mode.ci) {
    console.log('CI 모드: 원격 동기 검사 대신 워크플로가 대상 커밋이 origin/main 의 조상인지 확인했습니다.')
    if (mode.ciDeploy) {
      const problem = checkBuildArtifact({
        isDir: (p) => existsSync(p) && statSync(p).isDirectory(),
        readStamp: () => (existsSync(BUILD_STAMP_FILE) ? readFileSync(BUILD_STAMP_FILE, 'utf-8') : null),
        head: gitHead(),
        expectedSha: process.env.DEPLOY_SHA,
      })
      if (problem) {
        console.error(problem)
        process.exit(1)
      }
      console.log('build 잡의 산출물을 확인했습니다. 빌드는 다시 하지 않습니다.')
    }
  } else if (skipSync) {
    console.warn(`경고: ${ALLOW_UNSYNCED_FLAG} 로 원격 동기 검사를 건너뜁니다. 로컬 HEAD 가 origin/main 과 다를 수 있습니다.`)
  } else {
    const message = syncMessage(checkRemoteSync(execGit))
    if (message) {
      console.error(`${message}\n`)
      process.exit(1)
    }
  }
  if (mode.check) {
    console.log(skipSync
      ? `가드 통과: 빌드 입력이 깨끗합니다. 원격 동기 검사는 ${ALLOW_UNSYNCED_FLAG} 로 건너뛰었습니다. (--check 이므로 빌드, 배포는 하지 않음)`
      : '가드 통과: 빌드 입력이 깨끗하고 origin/main 과 같습니다. (--check 이므로 빌드, 배포는 하지 않음)')
    return
  }
  const result = runSteps(mode.steps, (step) => execStep(step))
  if (!result.ok) {
    console.error(`\n${failureMessage(result.step, result.status, { ci: mode.ci })}`)
    process.exit(result.status ?? 1)
  }
  if (mode.ciBuild) {
    const head = gitHead()
    if (!head) {
      console.error('git rev-parse HEAD 를 읽지 못해 빌드한 커밋을 적지 못했습니다.')
      process.exit(1)
    }
    writeFileSync(BUILD_STAMP_FILE, `${head}\n`)
    console.log(`\n빌드 완료(${head}). 배포는 deploy 잡이 이 산출물로 합니다.`)
    return
  }
  console.log(mode.corpusOnly ? '\nCORPUS KV 업로드를 마쳤습니다. 페이지는 건드리지 않았습니다.' : '\n배포 완료. 페이지와 CORPUS KV 를 함께 갱신했습니다.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
