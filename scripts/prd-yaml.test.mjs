import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// prd.yaml 은 구현 현황의 기준(CLAUDE.md)이라 사람과 에이전트가 손으로 고친다. 목록 항목 첫 줄에
// "...(C9K-430): ..." 처럼 콜론과 공백이 들어가면 그 항목이 키로 읽혀, 여러 줄로 이어질 때
// 파일 전체가 파싱에 실패한다(C9K-473). 그런 항목은 따옴표나 `- >-` 블록으로 쓴다.
describe('.claude/rules/prd.yaml', () => {
  it('YAML 로 끝까지 읽힌다', () => {
    const text = readFileSync(join(ROOT, '.claude/rules/prd.yaml'), 'utf8')
    const doc = yaml.load(text)
    expect(doc).toBeTypeOf('object')
    expect(doc).not.toBeNull()
  })
})
