import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findDirtyPaths, BUILD_INPUT_PREFIXES, DEPLOY_STEPS, runSteps, failureMessage, checkRemoteSync, syncMessage, ALLOW_UNSYNCED_FLAG, LEGACY_CI_FLAG, CI_BUILD_FLAG, CI_DEPLOY_FLAG, CORPUS_ONLY_FLAG, CORPUS_ONLY_STEPS, CI_BUILD_STEPS, CI_DEPLOY_STEPS, CI_CORPUS_ONLY_STEPS, BUILD_STAMP_FILE, BUILD_OUTPUT_DIRS, checkBuildArtifact, parseMode, stepEnv, execStep, CLOUDFLARE_ENV_PATTERN } from './deploy.mjs'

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
 * - tsconfig.json paths 별칭(`@/…`, `@interview-domain/…`): 상대 import 와 같이 해석해 따라간다
 * - 설정 파일(CONFIG_ENTRY_FILES)이 import 하는 파일: velite, next, postcss 가 명령에 안 적힌 채 읽는다
 * - 명령에 적힌 스크립트 파일(.mjs/.js/.ts 등)과, 그 파일의 상대 경로 import:
 *   `from '...'`, 부수효과 `import '...'`, 동적 `import('...')`, `require('...')`, 큰따옴표 포함
 * pkg 와 파일 읽기를 주입받아 실제 레포 없이도 각 경로를 검사할 수 있다.
 * @returns {string[]} 레포 루트 기준 파일 경로
 */
export function traceBuildFiles(pkg, read, exists) {
  const aliases = readAliases(read, exists)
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
    for (const m of src.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1]
      const base = /^\.{1,2}\//.test(spec) ? normalize(join(dirname(file), spec)) : resolveAlias(spec, aliases)
      if (!base) continue
      const exts = ['.mjs', '.js', '.ts', '.tsx', '.mts']
      const hit = [base, ...exts.map((e) => base + e), ...exts.map((e) => `${base}/index${e}`)].find(exists)
      if (hit) visitFile(hit)
    }
  }
  for (const name of ENTRY_SCRIPTS) visitScript(name)
  for (const f of CONFIG_ENTRY_FILES) if (exists(f)) visitFile(f)
  return [...files]
}

/**
 * tsconfig.json 의 compilerOptions.paths 를 [{ prefix, wildcard, targets }] 로 읽는다.
 * 레포 루트 기준 경로로 바꿔 둔다(baseUrl 이 없으면 paths 는 tsconfig 위치 기준).
 * tsconfig 는 주석을 허용하므로 줄 주석과 블록 주석을 걷어낸 뒤 파싱한다(문자열 안은 건드리지 않는다).
 * baseUrl 과 extends 는 해석하지 않는다. 있으면 조용히 틀린 경로를 내지 않도록 던진다.
 * name 은 오류 메시지에 쓸 파일 이름이다. 아래 두 옵션은 paths 가 비었는지만 보는 호출자(워커 tsconfig)가 켠다.
 * allowExtends 는 extends 가 ALLOWED_EXTENDS 하나일 때만 통과시킨다(부모를 같은 호출자가 따로 검사하는 경우).
 * 외부 패키지(@tsconfig/node22 등)를 가리키면 부모를 볼 수 없으므로 켜 있어도 던진다.
 * allowBaseUrl 은 baseUrl 만으로는 paths 가 생기지 않으므로 그 호출자에게는 거짓 양성이라 허용한다.
 */
export const ALLOWED_EXTENDS = './tsconfig.json'
export function parseTsconfigPaths(text, tsconfigDir = '.', name = 'tsconfig.json', { allowExtends = false, allowBaseUrl = false } = {}) {
  // 문자열을 먼저 삼켜야 "@/*" 같은 경로 안의 `/*` 를 블록 주석으로 오독하지 않는다
  const json = text.replace(/("(?:\\.|[^"\\])*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, str) => str ?? '')
  let config
  try {
    config = JSON.parse(json)
  } catch (e) {
    throw new Error(`${name} 을 JSON 으로 읽지 못했다: ${e.message}`)
  }
  const unsupported = (key) => new Error(`${name} 에 ${key} 가 있다. 해석하지 않는 옵션이므로 parseTsconfigPaths 의 해석 로직도 함께 고쳐야 한다`)
  if (config.compilerOptions?.baseUrl !== undefined && !allowBaseUrl) throw unsupported('compilerOptions.baseUrl')
  if (config.extends !== undefined && !(allowExtends && config.extends === ALLOWED_EXTENDS)) {
    throw allowExtends
      ? new Error(`${name} 의 extends 는 ${ALLOWED_EXTENDS} 만 허용한다(받은 값: ${JSON.stringify(config.extends)}). 부모를 검사하지 않는 대상이면 해석 로직도 함께 고쳐야 한다`)
      : unsupported('extends')
  }
  const paths = config.compilerOptions?.paths ?? {}
  return Object.entries(paths).map(([pattern, targets]) => {
    const wildcard = pattern.endsWith('*')
    return {
      pattern,
      prefix: wildcard ? pattern.slice(0, -1) : pattern,
      wildcard,
      targets: targets.map((t) => normalize(join(tsconfigDir, t.replace(/\*$/, '')))),
    }
  })
}

const readAliases = (read, exists) => (exists('tsconfig.json') ? parseTsconfigPaths(read('tsconfig.json')) : [])

/** 별칭 import 를 레포 루트 기준 경로(확장자 전)로 바꾼다. 별칭이 아니면 null (node_modules 패키지 등). */
function resolveAlias(spec, aliases) {
  for (const a of aliases) {
    if (a.wildcard ? spec.startsWith(a.prefix) : spec === a.pattern) {
      const rest = a.wildcard ? spec.slice(a.prefix.length) : ''
      return normalize(join(a.targets[0], rest))
    }
  }
  return null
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

describe('tsconfig paths 별칭', () => {
  const covered = (p) => findDirtyPaths(` M ${p}\n`).length === 1

  it('모든 별칭 대상은 BUILD_INPUT_PREFIXES 아래다', () => {
    const aliases = parseTsconfigPaths(repoRead('tsconfig.json'))
    // 별칭이 하나도 안 읽히면 아래 검사가 빈 채로 통과하므로 먼저 막는다
    expect(aliases.length, 'tsconfig.json paths 가 비었다. 읽기가 깨졌나?').toBeGreaterThan(0)
    for (const a of aliases) {
      for (const t of a.targets) {
        expect(covered(t.endsWith('/') ? `${t}x` : t), `별칭 ${a.pattern} -> ${t} 가 BUILD_INPUT_PREFIXES 에 없다`).toBe(true)
      }
    }
  })

  it('워커 tsconfig 는 별칭을 선언하지 않는다: 추적은 루트 tsconfig 만 읽는다', () => {
    for (const f of ['workers/interview/tsconfig.json', 'workers/interview/tsconfig.local.json']) {
      // tsconfig.local.json 은 같은 목록의 tsconfig.json 을 extends 하고(ALLOWED_EXTENDS 로 고정), 부모도 이 반복에서 검사한다.
      // paths 만 본다: baseUrl 은 paths 를 만들지 않으므로 허용한다
      expect(parseTsconfigPaths(repoRead(f), dirname(f), f, { allowExtends: true, allowBaseUrl: true }), `${f} 에 paths 가 생겼다. 추적이 읽도록 넓혀야 한다`).toEqual([])
    }
  })
})

describe('.gitignore 에 든 빌드 입력', () => {
  // --no-index: 이미 추적 중인 파일도 .gitignore 규칙만으로 판정한다(없으면 추적 파일은 항상 '무시 안 됨').
  // git check-ignore: 종료 0 이면 무시됨, 1 이면 무시 안 됨, 그 밖(128 등)은 git 호출 자체의 실패
  const isIgnored = (p) => {
    const r = spawnSync('git', ['check-ignore', '-q', '--no-index', '--', p], { cwd: ROOT })
    if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore 실패 (exit ${r.status ?? 'signal'}): ${p}\n${r.stderr ?? ''}`)
    return r.status === 0
  }

  it('BUILD_INPUT_PREFIXES 항목은 무시되지 않는다', () => {
    for (const p of BUILD_INPUT_PREFIXES) expect(isIgnored(p), `${p} 가 .gitignore 에 걸린다: git status 에 안 나타나 가드가 못 본다`).toBe(false)
  })

  it('빌드가 따라가는 파일은 무시되지 않는다', () => {
    const reached = traceBuildFiles(repoPkg(), repoRead, repoExists)
    expect(reached.length).toBeGreaterThan(0)
    for (const f of reached) expect(isIgnored(f), `${f} 가 .gitignore 에 걸린다: 빌드 입력인데 가드가 못 본다`).toBe(false)
  })

  it('검사가 실제로 무시를 알아본다 (.velite 는 무시된다)', () => {
    expect(isIgnored('.velite/x.json')).toBe(true)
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

  it('tsconfig paths 별칭 import 를 따라간다 (와일드카드와 정확 일치, 디렉터리 index)', () => {
    const files = {
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'], '@dom/*': ['./lib/dom/*'], '@cfg': ['./conf/index.ts'] } } }),
      'velite.config.ts': "import { a } from '@/lib/a'\nimport { b } from '@dom/b'\nimport c from '@cfg'\nimport z from 'zod'",
      'src/lib/a.ts': "import '@/lib/deep/index'",
      'src/lib/deep/index.ts': '',
      'lib/dom/b.ts': '',
    }
    expect(trace({ build: 'next build' }, files)).toEqual(['lib/dom/b.ts', 'src/lib/a.ts', 'src/lib/deep/index.ts', 'velite.config.ts'])
  })

  it('tsconfig 가 주석을 담아도 paths 를 읽는다', () => {
    const text = '{\n  // 주석\n  "compilerOptions": { /* 블록 */ "paths": { "@x/*": ["./x/*"] } }\n}'
    expect(parseTsconfigPaths(text)).toMatchObject([{ prefix: '@x/', wildcard: true, targets: ['x/'] }])
  })

  describe('parseTsconfigPaths 가 해석하지 못하는 입력은 던진다', () => {
    const cfg = (o) => JSON.stringify(o)
    it('compilerOptions.baseUrl', () => {
      expect(() => parseTsconfigPaths(cfg({ compilerOptions: { baseUrl: '.' } }), '.', 'a.json')).toThrow(/a\.json 에 compilerOptions\.baseUrl/)
    })
    it('extends', () => {
      expect(() => parseTsconfigPaths(cfg({ extends: './tsconfig.json' }), '.', 'b.json')).toThrow(/b\.json 에 extends/)
    })
    it('JSON 파싱 실패는 파일 이름을 담는다', () => {
      expect(() => parseTsconfigPaths('{ "compilerOptions": ', '.', 'c.json')).toThrow(/c\.json 을 JSON 으로 읽지 못했다/)
    })
    it('allowExtends 여도 ./tsconfig.json 이 아닌 extends 는 던진다', () => {
      expect(() => parseTsconfigPaths(cfg({ extends: '@tsconfig/node22/tsconfig.json' }), '.', 'd.json', { allowExtends: true })).toThrow(/d\.json 의 extends 는 \.\/tsconfig\.json 만 허용/)
      expect(parseTsconfigPaths(cfg({ extends: './tsconfig.json' }), '.', 'd.json', { allowExtends: true })).toEqual([])
    })
    it('allowBaseUrl 이면 baseUrl 을 통과시킨다', () => {
      expect(parseTsconfigPaths(cfg({ compilerOptions: { baseUrl: '.' } }), '.', 'e.json', { allowBaseUrl: true })).toEqual([])
    })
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

describe('단계별 Cloudflare 자격 env (C9K-486)', () => {
  const CREDS = {
    CLOUDFLARE_API_TOKEN: 'tok',
    CLOUDFLARE_ACCOUNT_ID: 'acc',
    CLOUDFLARE_API_KEY: 'key',
    CLOUDFLARE_EMAIL: 'e',
    CF_API_TOKEN: 'legacy',
    CF_ACCOUNT_ID: 'legacy-acc',
  }
  const BASE = { PATH: '/usr/bin', HOME: '/home/x', GITHUB_ACTIONS: 'true', NODE_ENV: 'production' }
  const env = { ...BASE, ...CREDS }

  it('자격 env 를 받는 단계는 wrangler deploy 와 CORPUS 업로드뿐이다', () => {
    expect(DEPLOY_STEPS.filter((s) => s.cloudflare).map((s) => s.name)).toEqual(['deploy', 'corpus'])
    expect(CORPUS_ONLY_STEPS.filter((s) => s.cloudflare).map((s) => s.name)).toEqual(['corpus'])
  })

  it('빌드 단계(velite, next build, check-draft-leak)에는 자격 env 가 하나도 가지 않는다', () => {
    const build = DEPLOY_STEPS.find((s) => s.name === 'build')
    const velite = CORPUS_ONLY_STEPS.find((s) => s.name === 'velite')
    for (const step of [build, velite]) {
      const passed = stepEnv(step, env)
      for (const key of Object.keys(CREDS)) expect(passed, `${step.name} 에 ${key}`).not.toHaveProperty(key)
      expect(Object.keys(passed).filter((k) => CLOUDFLARE_ENV_PATTERN.test(k))).toEqual([])
      // 나머지 env 는 그대로 넘긴다 (PATH 가 없으면 npm 을 못 찾는다)
      expect(passed).toEqual(BASE)
    }
  })

  it('wrangler 단계에는 받은 env 를 그대로 넘긴다 (로컬 동작과 CI 배포가 바뀌지 않는다)', () => {
    for (const step of DEPLOY_STEPS.filter((s) => s.cloudflare)) expect(stepEnv(step, env)).toBe(env)
  })

  it('허용 표시가 없는 새 단계는 기본으로 토큰을 받지 못한다', () => {
    expect(stepEnv({ name: 'new', cmd: 'x', args: [] }, env)).toEqual(BASE)
  })

  it('받은 env 를 고치지 않는다', () => {
    const copy = { ...env }
    stepEnv(DEPLOY_STEPS[0], env)
    expect(env).toEqual(copy)
  })

  it('실제 자식 프로세스에서도 빌드 단계는 토큰을 보지 못하고 배포 단계는 본다', () => {
    const probe = ['-e', 'process.exit(process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN ? 3 : 0)']
    const asStep = (name) => ({ ...DEPLOY_STEPS.find((s) => s.name === name), cmd: process.execPath, args: probe, cwd: undefined })
    expect(execStep(asStep('build'), { ...process.env, ...CREDS })).toBe(0)
    expect(execStep(asStep('deploy'), { ...process.env, ...CREDS })).toBe(3)
  })
})

describe('원격 동기 검사 (C9K-462)', () => {
  // git 호출을 흉내낸다: fetch 결과와 rev-list 출력("ahead behind")을 정한다.
  const fakeGit = ({ fetch = 0, counts = '0\t0', countsStatus = 0, fetchErr = '' } = {}) => {
    const calls = []
    const git = (args) => {
      calls.push(args.join(' '))
      if (args[0] === 'fetch') return { status: fetch, stdout: '', stderr: fetchErr }
      return { status: countsStatus, stdout: `${counts}\n` }
    }
    return { git, calls }
  }

  it('같은 HEAD 는 통과하고 안내문이 없다', () => {
    const { git, calls } = fakeGit()
    const r = checkRemoteSync(git)
    expect(r.state).toBe('synced')
    expect(syncMessage(r)).toBeNull()
    expect(calls).toEqual(['fetch origin +refs/heads/main:refs/remotes/origin/main', 'rev-list --left-right --count HEAD...origin/main'])
  })

  it('뒤처진 HEAD 는 멈추고 pull --ff-only 를 안내한다', () => {
    const r = checkRemoteSync(fakeGit({ counts: '0\t30' }).git)
    expect(r).toMatchObject({ state: 'behind', behind: 30 })
    expect(syncMessage(r)).toContain('git pull --ff-only origin main')
  })

  it('갈라진 HEAD 는 멈추고 pull --ff-only 를 안내한다', () => {
    const r = checkRemoteSync(fakeGit({ counts: '2\t3' }).git)
    expect(r).toMatchObject({ state: 'diverged', ahead: 2, behind: 3 })
    expect(syncMessage(r)).toContain('git pull --ff-only origin main')
  })

  it('로컬이 앞선 HEAD 도 멈춘다', () => {
    const r = checkRemoteSync(fakeGit({ counts: '1\t0' }).git)
    expect(r).toMatchObject({ state: 'ahead', ahead: 1 })
    expect(syncMessage(r)).toContain('push 하지 않은 커밋')
  })

  it('fetch 실패는 멈추고 이유를 출력하며 비교하지 않는다', () => {
    const { git, calls } = fakeGit({ fetch: 128 })
    const r = checkRemoteSync(git)
    expect(r.state).toBe('error')
    expect(syncMessage(r)).toContain('git fetch origin main 실패 (exit 128)')
    expect(calls).toEqual(['fetch origin +refs/heads/main:refs/remotes/origin/main'])
  })

  it('fetch 실패 이유에 git 의 stderr 를 붙인다', () => {
    const r = checkRemoteSync(fakeGit({ fetch: 128, fetchErr: 'fatal: unable to access\n' }).git)
    expect(syncMessage(r)).toContain('git: fatal: unable to access')
  })

  it('비교 출력이 이상하면 통과시키지 않는다', () => {
    expect(checkRemoteSync(fakeGit({ counts: 'garbage' }).git).state).toBe('error')
    expect(checkRemoteSync(fakeGit({ countsStatus: 128 }).git).state).toBe('error')
  })

  it('막는 안내문마다 우회 플래그를 알려 준다', () => {
    for (const counts of ['0\t1', '1\t1', '1\t0']) {
      expect(syncMessage(checkRemoteSync(fakeGit({ counts }).git))).toContain(ALLOW_UNSYNCED_FLAG)
    }
  })

  it('임시 저장소에서 실제 git 으로도 같은 판정을 낸다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-sync-'))
    try {
      // 훅 안에서 돌면 GIT_DIR, GIT_INDEX_FILE 이 원 저장소를 가리킬 수 있어 걸러 낸다
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
      const run = (cwd, ...args) => {
        const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, env, encoding: 'utf-8' })
        if (r.status !== 0) throw new Error(r.stderr)
        return r
      }
      const remote = join(dir, 'remote.git')
      const a = join(dir, 'a')
      const b = join(dir, 'b')
      run(dir, 'init', '--bare', '-b', 'main', remote)
      run(dir, 'clone', remote, a)
      run(a, 'commit', '--allow-empty', '-m', 'c1')
      run(a, 'push', 'origin', 'main')
      run(dir, 'clone', remote, b)
      const gitIn = (cwd) => (args) => {
        const r = spawnSync('git', args, { cwd, env, encoding: 'utf-8' })
        return { status: r.status, stdout: r.stdout, stderr: r.stderr }
      }
      expect(checkRemoteSync(gitIn(b)).state).toBe('synced')
      run(a, 'commit', '--allow-empty', '-m', 'c2')
      run(a, 'push', 'origin', 'main')
      expect(checkRemoteSync(gitIn(b))).toMatchObject({ state: 'behind', behind: 1 })
      run(b, 'commit', '--allow-empty', '-m', 'b1')
      expect(checkRemoteSync(gitIn(b))).toMatchObject({ state: 'diverged', ahead: 1, behind: 1 })
      run(b, 'reset', '--hard', 'origin/main')
      run(b, 'commit', '--allow-empty', '-m', 'b2')
      expect(checkRemoteSync(gitIn(b))).toMatchObject({ state: 'ahead', ahead: 1 })
      expect(checkRemoteSync(gitIn(dir)).state).toBe('error')
      // refspec 이 없는 클론: 기본 fetch 는 origin/main 을 갱신하지 않아 낡은 ref 로 "같음" 이 나오던 사례
      const c = join(dir, 'c')
      run(dir, 'clone', remote, c)
      run(c, 'config', '--unset-all', 'remote.origin.fetch')
      expect(checkRemoteSync(gitIn(c)).state).toBe('synced')
      run(a, 'commit', '--allow-empty', '-m', 'c3')
      run(a, 'push', 'origin', 'main')
      expect(checkRemoteSync(gitIn(c))).toMatchObject({ state: 'behind', behind: 1 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('CI 모드 (ADR-048, C9K-493 에서 build 와 deploy 로 나눔)', () => {
  const GHA = { GITHUB_ACTIONS: 'true' }

  it('CI 모드는 GitHub Actions 밖에서 거부한다', () => {
    for (const flag of [CI_BUILD_FLAG, CI_DEPLOY_FLAG]) {
      expect(parseMode(['node', 'deploy.mjs', flag], {}).error, flag).toMatch(/GitHub Actions/)
      expect(parseMode(['node', 'deploy.mjs', flag], { GITHUB_ACTIONS: 'false' }).error, flag).toBeDefined()
    }
  })

  it('예전 --ci 는 Actions 안에서도 거부한다 (빌드와 토큰이 한 잡에 모이던 경로)', () => {
    expect(parseMode(['node', 'deploy.mjs', LEGACY_CI_FLAG], GHA).error).toMatch(/C9K-493/)
    expect(parseMode(['node', 'deploy.mjs', LEGACY_CI_FLAG, CORPUS_ONLY_FLAG], GHA).error).toBeDefined()
  })

  it('--ci-build 는 원격 동기 검사를 건너뛰고 빌드만 한다: Cloudflare 단계가 없다', () => {
    const mode = parseMode(['node', 'deploy.mjs', CI_BUILD_FLAG], GHA)
    expect(mode.error).toBeUndefined()
    expect(mode.skipSync).toBe(true)
    expect(mode.steps).toBe(CI_BUILD_STEPS)
    expect(CI_BUILD_STEPS.map((s) => s.name)).toEqual(['build'])
    expect(CI_BUILD_STEPS.filter((s) => s.cloudflare)).toEqual([])
  })

  it('--ci-deploy 는 빌드하지 않고 wrangler deploy 와 CORPUS 업로드만 한다', () => {
    const mode = parseMode(['node', 'deploy.mjs', CI_DEPLOY_FLAG], GHA)
    expect(mode.error).toBeUndefined()
    expect(mode.skipSync).toBe(true)
    expect(mode.steps).toBe(CI_DEPLOY_STEPS)
    expect(CI_DEPLOY_STEPS.map((s) => s.name)).toEqual(['deploy', 'corpus'])
    for (const step of CI_DEPLOY_STEPS) {
      expect(step.args).not.toContain('build')
      expect(step.args).not.toContain('velite')
    }
  })

  it('두 CI 단계를 합치면 로컬 배포의 단계와 같다 (단계 정의를 따로 두지 않는다)', () => {
    expect([...CI_BUILD_STEPS, ...CI_DEPLOY_STEPS]).toEqual(DEPLOY_STEPS)
  })

  it('--ci-build 와 --ci-deploy 는 함께 쓰지 않는다', () => {
    expect(parseMode(['node', 'deploy.mjs', CI_BUILD_FLAG, CI_DEPLOY_FLAG], GHA).error).toBeDefined()
  })

  it('CI 모드와 --check 는 함께 쓰지 않는다', () => {
    for (const flag of [CI_BUILD_FLAG, CI_DEPLOY_FLAG]) expect(parseMode(['node', 'deploy.mjs', flag, '--check'], GHA).error, flag).toBeDefined()
  })

  it('로컬 기본은 동기 검사를 하고, --allow-unsynced 만 건너뛴다', () => {
    expect(parseMode(['node', 'deploy.mjs'], {}).skipSync).toBe(false)
    expect(parseMode(['node', 'deploy.mjs'], {}).steps).toBe(DEPLOY_STEPS)
    expect(parseMode(['node', 'deploy.mjs', ALLOW_UNSYNCED_FLAG], {}).skipSync).toBe(true)
  })

  it('CI 의 --corpus-only 는 build 잡의 .velite 로 업로드만 한다 (velite 를 다시 돌리지 않는다)', () => {
    const mode = parseMode(['node', 'deploy.mjs', CI_DEPLOY_FLAG, CORPUS_ONLY_FLAG], GHA)
    expect(mode.error).toBeUndefined()
    expect(mode.steps).toBe(CI_CORPUS_ONLY_STEPS)
    expect(mode.steps.map((s) => s.name)).toEqual(['corpus'])
    expect(parseMode(['node', 'deploy.mjs', CI_BUILD_FLAG, CORPUS_ONLY_FLAG], GHA).error).toBeDefined()
  })

  it('로컬 --corpus-only 는 velite 빌드 뒤 업로드만 한다', () => {
    const mode = parseMode(['node', 'deploy.mjs', CORPUS_ONLY_FLAG], {})
    expect(mode.steps.map((s) => s.name)).toEqual(['velite', 'corpus'])
    expect(CORPUS_ONLY_STEPS.find((s) => s.name === 'corpus')).toBe(DEPLOY_STEPS.find((s) => s.name === 'corpus'))
    for (const step of CORPUS_ONLY_STEPS) expect(step.args).not.toContain('--remote')
  })

  it('--corpus-only 와 --check 는 함께 쓰지 않는다', () => {
    expect(parseMode(['node', 'deploy.mjs', CORPUS_ONLY_FLAG, '--check'], {}).error).toBeDefined()
  })

  it('CI 의 업로드 실패 안내는 워크플로를 corpus_only 로 다시 실행하라고 알린다', () => {
    const corpus = DEPLOY_STEPS.find((s) => s.name === 'corpus')
    const msg = failureMessage(corpus, 1, { ci: true })
    expect(msg).toContain('페이지는 이미 배포됐고')
    expect(msg).toContain('corpus_only')
    expect(failureMessage(corpus, 1)).toContain('cd workers/interview')
  })

  it('배포 워크플로가 부르는 스크립트와 그 import 는 가드 목록에 있다', () => {
    const workflow = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    const called = [...workflow.matchAll(/\bnode\s+(scripts\/[\w./-]+\.mjs)/g)].map((m) => m[1])
    expect(called).toEqual(expect.arrayContaining(['scripts/deploy.mjs', 'scripts/deploy-target.mjs', 'scripts/render-wrangler-config.mjs']))
    // 워크플로의 node 호출을 하나의 진입 스크립트처럼 보고 같은 추적을 돌린다
    const reached = traceBuildFiles({ scripts: { build: called.map((f) => `node ${f}`).join(' && ') } }, repoRead, repoExists)
    for (const f of called) expect(reached).toContain(f)
    for (const file of reached) {
      expect(findDirtyPaths(` M ${file}\n`), `${file} 이 BUILD_INPUT_PREFIXES 에 없다`).toHaveLength(1)
    }
  })
})

describe('deploy 잡의 빌드 산출물 확인 (C9K-493)', () => {
  const SHA = 'a'.repeat(40)
  const ok = { isDir: () => true, readStamp: () => `${SHA}\n`, head: SHA, expectedSha: SHA }

  it('산출물이 모두 있고 sha 가 맞으면 통과한다', () => {
    expect(checkBuildArtifact(ok)).toBeNull()
  })

  it('out/ 이나 .velite 가 없으면 멈춘다', () => {
    expect(BUILD_OUTPUT_DIRS).toEqual(['out', '.velite'])
    for (const dir of BUILD_OUTPUT_DIRS) {
      expect(checkBuildArtifact({ ...ok, isDir: (p) => p !== dir }), dir).toContain(dir)
    }
  })

  it('sha 파일이 없거나 비었으면 멈춘다', () => {
    expect(checkBuildArtifact({ ...ok, readStamp: () => null })).toContain(BUILD_STAMP_FILE)
    expect(checkBuildArtifact({ ...ok, readStamp: () => '  \n' })).toContain(BUILD_STAMP_FILE)
  })

  it('워크플로가 고른 sha 를 받지 못했으면 멈춘다', () => {
    expect(checkBuildArtifact({ ...ok, expectedSha: undefined })).toContain('DEPLOY_SHA')
    expect(checkBuildArtifact({ ...ok, expectedSha: '' })).toContain('DEPLOY_SHA')
  })

  it('다른 커밋의 빌드면 멈춘다', () => {
    expect(checkBuildArtifact({ ...ok, readStamp: () => 'b'.repeat(40) })).toContain('다릅니다')
  })

  it('체크아웃이 배포할 커밋과 다르면 멈춘다', () => {
    expect(checkBuildArtifact({ ...ok, head: 'c'.repeat(40) })).toContain('체크아웃')
    expect(checkBuildArtifact({ ...ok, head: null })).toContain('체크아웃')
  })

  it('sha 파일은 gitignore 대상이다: deploy 잡의 미커밋 검사와 로컬 작업트리를 더럽히지 않는다', () => {
    const r = spawnSync('git', ['check-ignore', '--no-index', '-q', BUILD_STAMP_FILE], { cwd: ROOT })
    expect(r.status).toBe(0)
    expect(findDirtyPaths(`?? ${BUILD_STAMP_FILE}\n`)).toEqual([])
  })
})
