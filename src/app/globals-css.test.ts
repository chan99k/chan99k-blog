import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { transform } from 'lightningcss'
import { describe, expect, it } from 'vitest'

const cssPath = fileURLToPath(new URL('./globals.css', import.meta.url))
const cssDir = dirname(cssPath)
const source = readFileSync(cssPath, 'utf8')

// @tailwindcss/postcss 는 from 경로별로 스캐너를 캐시한다. 소스를 바꾼 css 는 다른 from 으로 넘긴다
// (같은 경로면 앞선 컴파일의 @source 로 스캔한다). from 은 상대 @source 의 기준 디렉터리도 정한다
async function compile(css: string, from = cssPath) {
  const result = await postcss([tailwind()]).process(css, { from })
  return result.css
}

// 이 파일도 src/ 라서 스캔된다. 클래스 후보 문자열을 리터럴로 적으면 실제 산출물에 섞이므로 조각으로 조립한다.
const frag = (...parts: string[]) => parts.join('')
const esc = (cls: string) => cls.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`)
const inContent = frag('text-[', '17px]')
const inMdx = frag('leading-[', '1.777]')
const inDocs = frag('mt-[', '13.37px]')

// `@source "<경로>"` 의 경로 목록. 경로는 globals.css 기준이다.
const sourcePaths = [...source.matchAll(/^@source\s+"([^"]+)";/gm)].map((m) => m[1])

// 자동 감지를 끄고 허용 목록으로 스캔한다. 자동 감지는 레포 전체를 훑어 문서의 백틱 예시
// (폭 토큰 자리표시 예시)를 클래스 후보로 뽑고, 유효하지 않은 규칙이 나오면
// next dev(Turbopack) 의 CSS 파서가 거부해 모든 페이지가 500 을 낸다.
// 프로덕션 빌드는 이런 선언을 조용히 버려 통과하므로 여기서 잡는다.
describe('globals.css 의 Tailwind 산출물', () => {
  it('자동 감지를 끄고(source(none)) 허용 목록 @source 를 둔다', () => {
    expect(source).toMatch(/^@import "tailwindcss" source\(none\);/m)
    // 제외 목록(@source not)으로 되돌아가면 새 문서 폴더마다 같은 사고가 난다
    expect(source).not.toMatch(/^@source\s+not\b/m)
    // 클래스가 사는 곳: 컴포넌트와 페이지(src), 글 본문(content), MDX 컴포넌트 매핑
    expect(sourcePaths).toEqual(
      expect.arrayContaining(['../../src', '../../content', '../../mdx-components.tsx']),
    )
    // 경로가 오타나 이동으로 어긋나면 스캔이 조용히 빠진다
    for (const p of sourcePaths) expect(existsSync(resolve(cssDir, p)), p).toBe(true)
  })

  it('엄격 파서(errorRecovery 없음)를 통과한다', async () => {
    const css = await compile(source)
    expect(() =>
      transform({ filename: 'globals.css', code: Buffer.from(css), errorRecovery: false }),
    ).not.toThrow()
  }, 60_000)

  it('허용 목록 밖 문서의 백틱 예시는 산출물에 들어가지 않는다', async () => {
    const css = await compile(source)
    // .claude/rules/frontend.md 등 문서에 적힌 자리표시 예시. 자동 감지였다면 이 규칙이 생겼다
    expect(css).not.toContain(frag('--width-', '\\*'))
  }, 60_000)

  it('src/ 의 클래스는 스캔된다', async () => {
    const css = await compile(source)
    // 페이지 폭 토큰 클래스. 레이아웃의 기반이라 사라질 일이 거의 없다
    expect(css).toContain('.max-w-\\[var\\(--width-content\\)\\]')
    expect(css).toContain('.max-w-\\[var\\(--width-wide\\)\\]')
  }, 60_000)

  it('content/ 와 mdx-components.tsx 경로의 클래스는 스캔된다', async () => {
    // 레포 콘텐츠(글 본문의 클래스)에 기대지 않도록, 실제 globals.css 의 @source 경로를
    // 임시 폴더로 바꿔 같은 허용 목록 방식이 그 경로의 클래스를 뽑는지 본다.
    const dir = mkdtempSync(join(tmpdir(), 'globals-css-'))
    try {
      mkdirSync(join(dir, 'content'))
      writeFileSync(join(dir, 'content', 'post.md'), `<p class="${inContent}">x</p>\n`)
      writeFileSync(join(dir, 'mdx-components.tsx'), `export const c = "${inMdx}"\n`)
      mkdirSync(join(dir, 'docs'))
      writeFileSync(join(dir, 'docs', 'note.md'), `\`${inDocs}\`\n`)
      const rewritten = source
        .replace('"../../content"', JSON.stringify(join(dir, 'content')))
        .replace('"../../mdx-components.tsx"', JSON.stringify(join(dir, 'mdx-components.tsx')))
      expect(rewritten).not.toBe(source)
      const css = await compile(rewritten, join(cssDir, 'globals-fixture.css'))
      expect(css).toContain(`.${esc(inContent)}`)
      expect(css).toContain(`.${esc(inMdx)}`)
      // 허용 목록에 없는 폴더(docs)는 같은 디렉터리에 있어도 스캔되지 않는다
      expect(css).not.toContain(esc(inDocs))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
