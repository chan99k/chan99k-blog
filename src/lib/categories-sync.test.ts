/**
 * 카테고리 목록 3중 동기화 테스트.
 *
 * velite.config.ts(CATEGORIES, SSOT) / src/lib/content.ts(CATEGORIES) /
 * workers/interview/src/application/usecases/SavePostDraft.ts(CATEGORIES)는
 * 서로 import할 수 없는 경계(어드민은 워커 바운더리 안에서 블로그를 import할 수
 * 없다 - ADR-035, ESLint no-restricted-imports)에 있어 각자 복사본을 든다.
 * 세 파일을 텍스트로 읽어 배열을 파싱하고 집합으로 비교한다 - 하나가 어긋나면
 * 어느 파일이 다른지 메시지에 바로 드러난다.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

const FILES = {
  'velite.config.ts': `${ROOT}velite.config.ts`,
  'src/lib/content.ts': `${ROOT}src/lib/content.ts`,
  'workers/interview/src/application/usecases/SavePostDraft.ts': `${ROOT}workers/interview/src/application/usecases/SavePostDraft.ts`,
  'src/components/editor/categories.ts': `${ROOT}src/components/editor/categories.ts`,
} as const

/** `const CATEGORIES = [ ... ] as const` 블록에서 따옴표로 감싼 항목만 뽑는다 */
function parseCategories(filePath: string): string[] {
  const text = readFileSync(filePath, 'utf-8')
  const match = text.match(/CATEGORIES\s*=\s*\[([^\]]*)\]/)
  if (!match) throw new Error(`${filePath}에서 CATEGORIES 배열을 찾지 못했습니다`)
  const body = match[1]
  return [...body.matchAll(/['"]([a-z0-9-]+)['"]/g)].map((m) => m[1])
}

describe('카테고리 목록 3곳 동기화', () => {
  const parsed = Object.entries(FILES).map(([label, filePath]) => ({
    label,
    categories: parseCategories(filePath),
  }))

  it('세 파일 모두 CATEGORIES를 담고 있다', () => {
    for (const { label, categories } of parsed) {
      expect(categories.length, `${label}의 CATEGORIES가 비어 있습니다`).toBeGreaterThan(0)
    }
  })

  it('세 파일의 카테고리 집합이 모두 같다', () => {
    const [baseline, ...rest] = parsed
    const baselineSet = new Set(baseline.categories)
    for (const { label, categories } of rest) {
      const diff = new Set([...categories, ...baselineSet].filter((c) => !(baselineSet.has(c) && categories.includes(c))))
      expect(
        new Set(categories),
        `${label}의 카테고리 집합이 ${baseline.label}과 다릅니다 (차이: ${[...diff].join(', ')})`,
      ).toEqual(baselineSet)
    }
  })
})
