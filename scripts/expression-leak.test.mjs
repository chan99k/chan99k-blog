import { describe, it, expect } from 'vitest'
import { expressionPieces, findExpressionLeaks } from './expression-leak.mjs'

const expr = (slug, status, raw) => ({ slug, status, raw })
const file = (path, body) => ({ path, body })
const draft = expr('d', 'draft', '\n장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.\n짧은 줄\n')

describe('expressionPieces', () => {
  it('본문의 줄 가운데 12자 이상만 조각이다', () => {
    expect(expressionPieces(draft)).toEqual(['장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.'])
  })
})

describe('findExpressionLeaks (draft 표현 누출 검사)', () => {
  it('draft 표현의 글자가 산출물에 없으면 통과한다', () => {
    expect(findExpressionLeaks([draft], [file('out/index.html', '<p>다른 글</p>')])).toEqual([])
  })

  it('원문, HTML 이스케이프, JSON 이스케이프 어느 모양으로 실려도 잡는다', () => {
    const piece = '장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.'
    for (const body of [piece, JSON.stringify({ v: piece }), JSON.stringify(JSON.stringify({ v: piece }))]) {
      expect(findExpressionLeaks([draft], [file('out/x', body)])).toHaveLength(1)
    }
  })

  it('발행된 표현이나 발행된 문서에 이미 있는 글자는 누출이 아니다', () => {
    const body = '장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.'
    const pub = expr('p', 'published', body)
    expect(findExpressionLeaks([draft, pub], [file('out/x', body)])).toEqual([])
    expect(findExpressionLeaks([draft], [file('out/x', body)], [`앞말 ${body} 뒷말`])).toEqual([])
  })
})
