import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findDirtyPaths, BUILD_INPUT_PREFIXES, DEPLOY_STEPS, runSteps, failureMessage } from './deploy.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const ENTRY_SCRIPTS = ['build', 'deploy', 'deploy:check']
const FILE_EXT = '(?:mjs|cjs|js|mts|ts|tsx)'
// package.json 명령에 적히지 않아도 빌드 도구(velite, next, postcss, mdx)가 직접 읽는 설정 파일.
// 추적이 여기서도 출발해야 이 파일들이 import 하는 파일을 놓치지 않는다.
const CONFIG_ENTRY_FILES = ['velite.config.ts', 'next.config.ts', 'postcss.config.mjs', 'mdx-components.tsx']

// `npm run X` 호출. npm 과 run 사이, run 과 X 사이의 플래그(`-s`, `--silent`, `--silent=true`)를 건너뛴다.
// 값을 따로 받는 플래그(`-w foo`, `--prefix x`)는 해석하지 않는다: 잘못 읽으면 visitScript 의 strict 검사가 잡는다.
const FLAGS = String.raw`(?:\s+-{1,2}[\w-]+(?:=\S+)?)*`
const NPM_RUN = new RegExp(String.raw`npm${FLAGS}\s+run(?:-script)?${FLAGS}\s+([\w:.][\w:.-]*)`, 'g')

/**
 * 진입 스크립트(build, deploy, deploy:check)가 실행하는 모든 파일을 따라간 집합.
 * - npm 라이프사이클 훅: 따라가는 모든 스크립트의 pre/post 짝(prebuild, postbuild, postdeploy ...)
 * - `npm run X` 간접 호출
 * - `npm run --silent X`, `npm run -s X` 처럼 플래그가 붙은 호출
 * - 디렉터리 import(`./x` -> `./x/index.ts`)
 * - 설정 파일(CONFIG_ENTRY_FILES)이 import 하는 파일: velite, next, postcss 가 명령에 안 적힌 채 읽는다
 * - 명령에 적힌 스크립트 파일(.mjs/.js/.ts 등)과, 그 파일의 상대 경로 import:
 *   `from '...'`, 부수효과 `import '...'`, 동적 `import('...')`, `require('...')`, 큰따옴표 포함
 * pkg 와 파일 읽기를 주입받아 실제 레포 없이도 각 경로를 검사할 수 있다.
 * @returns {string[]} 레포 루트 기준 파일 경로
 */
export function traceBuildFiles(pkg, read, exists) {
  const files = new Set()
  const scripts = new Set()
  // strict: 명령에서 정규식으로 뽑은 이름이면, pkg.scripts 에 없을 때 조용히 넘기지 않고 실패시킨다.
  // `-w foo gen` 처럼 값을 받는 플래그를 정규식이 잘못 읽으면 추적이 끊기는데, 이를 시끄럽게 드러낸다.
  const visitScript = (name, strict = false) => {
    if (strict && pkg.scripts?.[name] === undefined) {
      throw new Error(`npm run 대상 '${name}' 이 package.json scripts 에 없다: 정규식이 명령을 잘못 읽었을 수 있다`)
    }
    if (scripts.has(name) || pkg.scripts?.[name] === undefined) return
    scripts.add(name)
    const cmd = pkg.scripts[name]
    visitScript(`pre${name}`)
    visitScript(`post${name}`)
    for (const m of cmd.matchAll(NPM_RUN)) visitScript(m[1], true)
    for (const m of cmd.matchAll(/npm\s+(test|start)\b/g)) visitScript(m[1])
    for (const m of cmd.matchAll(new RegExp(`(?:^|[\\s"'=])((?:\\./)?[\\w./-]+\\.${FILE_EXT})(?=$|[\\s"'])`, 'g'))) {
      const f = m[1].replace(/^\.\//, '')
      if (exists(f)) visitFile(f)
    }
  }
  const visitFile = (file) => {
    if (files.has(file)) return
    files.add(file)
    const src = read(file)
    for (const m of src.matchAll(/(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = normalize(join(dirname(file), m[1]))
      const exts = ['.mjs', '.js', '.ts', '.tsx', '.mts']
      const hit = [base, ...exts.map((e) => base + e), ...exts.map((e) => `${base}/index${e}`)].find(exists)
      if (hit) visitFile(hit)
    }
  }
  for (const name of ENTRY_SCRIPTS) visitScript(name)
  for (const f of CONFIG_ENTRY_FILES) if (exists(f)) visitFile(f)
  return [...files]
}

const repoPkg = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
const repoRead = (f) => readFileSync(join(ROOT, f), 'utf-8')
const repoExists = (f) => existsSync(join(ROOT, f)) && statSync(join(ROOT, f)).isFile()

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

  it('루트의 빌드 설정과 배포 입력 파일의 변경을 잡는다', () => {
    for (const f of ['mdx-components.tsx', 'tsconfig.json', 'postcss.config.mjs', 'SOUL.md']) {
      expect(findDirtyPaths(` M ${f}\n`), f).toHaveLength(1)
    }
  })

  it('산출물을 바꾸지 않는 루트 설정은 막지 않는다', () => {
    expect(findDirtyPaths(' M eslint.config.mjs\n M vitest.config.ts\n M .gitignore\n M README.md\n')).toEqual([])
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

  it('package.json 이 build, deploy 로 실행하는 파일은 전부 가드 목록에 있다', () => {
    const reached = traceBuildFiles(repoPkg(), repoRead, repoExists)
    // 추적이 비어 있으면 아래 검사가 아무것도 보지 않으므로 먼저 막는다
    expect(reached).toContain('scripts/prune-placeholder.mjs')
    expect(reached).toContain('scripts/check-draft-leak.mjs')
    expect(reached).toContain('scripts/route-leak.mjs')
    expect(reached).toContain('scripts/deploy.mjs')
    // 설정 파일 이름이 바뀌면(next.config.mjs 등) 조용히 추적 밖이 되므로 출발점이 실제로 닿는지 못 박는다
    for (const f of CONFIG_ENTRY_FILES) expect(reached, `${f} 가 추적에 안 잡힌다. 이름이 바뀌었나?`).toContain(f)
    for (const file of reached) {
      expect(findDirtyPaths(` M ${file}\n`), `${file} 이 BUILD_INPUT_PREFIXES 에 없다`).toHaveLength(1)
    }
  })

  it('predeploy 훅이 없다: npm 이 deploy.mjs 보다 먼저 실행해 가드가 보호할 수 없다', () => {
    const names = Object.keys(repoPkg().scripts)
    expect(names).not.toContain('predeploy')
    expect(names).not.toContain('predeploy:check')
  })

  it('목록의 scripts/ 항목은 실제로 있는 파일이다', () => {
    for (const p of BUILD_INPUT_PREFIXES.filter((p) => p.startsWith('scripts/'))) {
      expect(() => readFileSync(join(ROOT, p)), p).not.toThrow()
    }
  })
})

describe('traceBuildFiles: 누락 방지 추적의 범위', () => {
  const trace = (scripts, files) =>
    traceBuildFiles(
      { scripts },
      (f) => files[f] ?? '',
      (f) => f in files,
    ).sort()

  it('build 가 npm run 으로 부르는 스크립트의 파일을 따라간다', () => {
    expect(trace({ build: 'npm run gen && next build', gen: 'node scripts/gen.mjs' }, { 'scripts/gen.mjs': '' })).toEqual(['scripts/gen.mjs'])
  })

  it('pre, post 훅을 따라간다 (prebuild, postdeploy)', () => {
    const files = { 'scripts/a.mjs': '', 'scripts/b.mjs': '' }
    expect(trace({ build: 'next build', prebuild: 'node scripts/a.mjs' }, files)).toEqual(['scripts/a.mjs'])
    expect(trace({ deploy: 'node scripts/a.mjs', postdeploy: 'node scripts/b.mjs' }, files)).toEqual(['scripts/a.mjs', 'scripts/b.mjs'])
  })

  it('훅이 부르는 npm run 도 따라가고, 순환은 멈춘다', () => {
    const files = { 'scripts/x.mjs': '' }
    expect(trace({ build: 'npm run build', postbuild: 'npm run x', x: 'node scripts/x.mjs' }, files)).toEqual(['scripts/x.mjs'])
  })

  it('import 의 모든 형태를 따라간다: from, 부수효과, 큰따옴표, 동적, require', () => {
    const files = {
      'scripts/main.mjs': [
        "import { a } from './a.mjs'",
        "import './side.mjs'",
        'import { b } from "./dq.mjs"',
        "const m = await import('./dyn.mjs')",
        "const c = require('./cjs.cjs')",
        "export * from '../lib/re.mjs'",
      ].join('\n'),
      'scripts/a.mjs': '',
      'scripts/side.mjs': '',
      'scripts/dq.mjs': '',
      'scripts/dyn.mjs': '',
      'scripts/cjs.cjs': '',
      'lib/re.mjs': '',
    }
    expect(trace({ build: 'node scripts/main.mjs' }, files)).toEqual(
      ['lib/re.mjs', 'scripts/a.mjs', 'scripts/cjs.cjs', 'scripts/dq.mjs', 'scripts/dyn.mjs', 'scripts/main.mjs', 'scripts/side.mjs'],
    )
  })

  it('.mjs 가 아닌 스크립트와 확장자 없는 import 도 따라간다', () => {
    const files = { 'scripts/t.ts': "import './u'", 'scripts/u.ts': '', 'tools/v.js': '' }
    expect(trace({ build: 'tsx scripts/t.ts', deploy: 'node ./tools/v.js' }, files)).toEqual(['scripts/t.ts', 'scripts/u.ts', 'tools/v.js'])
  })

  it('npm run 에 플래그가 붙어도 스크립트를 따라간다 (--silent, -s)', () => {
    const files = { 'scripts/gen.mjs': '' }
    expect(trace({ build: 'npm run --silent gen', gen: 'node scripts/gen.mjs' }, files)).toEqual(['scripts/gen.mjs'])
    expect(trace({ build: 'npm run -s gen', gen: 'node scripts/gen.mjs' }, files)).toEqual(['scripts/gen.mjs'])
    expect(trace({ build: 'npm run --silent --if-present gen', gen: 'node scripts/gen.mjs' }, files)).toEqual(['scripts/gen.mjs'])
  })

  it('=값 플래그와 npm 앞의 플래그도 따라간다', () => {
    const files = { 'scripts/gen.mjs': '' }
    expect(trace({ build: 'npm run --silent=true gen', gen: 'node scripts/gen.mjs' }, files)).toEqual(['scripts/gen.mjs'])
    expect(trace({ build: 'npm -s run gen', gen: 'node scripts/gen.mjs' }, files)).toEqual(['scripts/gen.mjs'])
  })

  it('npm run 대상이 scripts 에 없으면 조용히 넘기지 않고 실패한다 (값을 받는 플래그 오독)', () => {
    const scripts = { build: 'npm run -w foo gen', gen: 'node scripts/gen.mjs' }
    expect(() => trace(scripts, { 'scripts/gen.mjs': '' })).toThrow(/foo/)
    expect(() => trace({ build: 'npm run --workspace foo gen' }, {})).toThrow(/foo/)
  })

  it('디렉터리 import 는 index 파일을 따라간다', () => {
    const files = { 'mdx-components.tsx': "import { C } from './src/components/mdx'", 'src/components/mdx/index.ts': '' }
    expect(trace({ build: 'next build' }, files)).toEqual(['mdx-components.tsx', 'src/components/mdx/index.ts'])
  })

  it('설정 파일이 import 하는 파일을 따라간다', () => {
    const files = {
      'velite.config.ts': "import { x } from './lib/schema'",
      'lib/schema.ts': '',
      'next.config.ts': "import './lib/next-extra.mjs'",
      'lib/next-extra.mjs': '',
      'postcss.config.mjs': '',
      'mdx-components.tsx': "import { C } from './lib/mdx-c'",
      'lib/mdx-c.ts': '',
    }
    expect(trace({ build: 'next build' }, files)).toEqual(
      ['lib/mdx-c.ts', 'lib/next-extra.mjs', 'lib/schema.ts', 'mdx-components.tsx', 'next.config.ts', 'postcss.config.mjs', 'velite.config.ts'],
    )
  })

  it('존재하지 않는 경로는 무시한다', () => {
    expect(trace({ build: 'node scripts/ghost.mjs' }, {})).toEqual([])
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
