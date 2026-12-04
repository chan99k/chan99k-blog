import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { transform } from 'lightningcss'
import { describe, expect, it } from 'vitest'

const cssPath = fileURLToPath(new URL('./globals.css', import.meta.url))

async function compile(source: string) {
  const result = await postcss([tailwind()]).process(source, { from: cssPath })
  return result.css
}

// 레포 전체를 자동 감지로 훑은 실제 산출물을 본다. 문서의 백틱 예시가 클래스 후보로 뽑혀
// `max-width: var(--width-*)` 같은 규칙이 생기면 next dev(Turbopack) 가 CSS 파싱에 실패해
// 모든 페이지가 500 을 낸다. 프로덕션 빌드는 이런 선언을 조용히 버려 통과하므로 여기서 잡는다.
describe('globals.css 의 Tailwind 산출물', () => {
  it('엄격 파서(errorRecovery 없음)를 통과한다', async () => {
    const css = await compile(readFileSync(cssPath, 'utf8'))
    expect(() =>
      transform({ filename: 'globals.css', code: Buffer.from(css), errorRecovery: false }),
    ).not.toThrow()
  }, 60_000)

  it('src/ 와 content/ 의 클래스는 여전히 스캔된다', async () => {
    const css = await compile(readFileSync(cssPath, 'utf8'))
    // src/ 의 폭 토큰 클래스
    expect(css).toContain('.max-w-\\[var\\(--width-content\\)\\]')
    expect(css).toContain('.max-w-\\[var\\(--width-wide\\)\\]')
    // content/ 글 본문에만 있는 className (src/ 에는 없다)
    expect(css).toContain('.text-xl')
  }, 60_000)
})
