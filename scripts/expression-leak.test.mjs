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

describe('expressionPieces: 한 줄짜리 긴 문단', () => {
  const long = expr(
    'l',
    'draft',
    '장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다. 배포는 작은 단위로 나누고 되돌리는 길을 먼저 확인합니다. 회고에서는 사람이 아니라 절차를 고칩니다.',
  )

  it('문장 단위로 나눈다. 줄 전체도 조각이다', () => {
    expect(expressionPieces(long)).toEqual([
      long.raw,
      '장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.',
      '배포는 작은 단위로 나누고 되돌리는 길을 먼저 확인합니다.',
      '회고에서는 사람이 아니라 절차를 고칩니다.',
    ])
  })

  it('앞 문장만 산출물에 실려도 잡는다', () => {
    const leaks = findExpressionLeaks([long], [file('out/x.html', '<p>장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.</p>')])
    expect(leaks).toHaveLength(1)
  })

  it('문장 끝이 없는 긴 글은 일정 길이씩 잘라 찾는다', () => {
    const noStop = expr('n', 'draft', '가나다라마바사아자차카타파하'.repeat(6))
    const pieces = expressionPieces(noStop)
    expect(pieces.length).toBeGreaterThan(1)
    // 줄 전체가 아니라 잘린 조각 하나만 실려도 잡는다
    const chunk = pieces.find((p) => p !== noStop.raw)
    expect(findExpressionLeaks([noStop], [file('out/x', chunk)])).toHaveLength(1)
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

describe('expressionPieces: 짧은 문장으로만 된 줄 (C9K-439)', () => {
  const short = expr('s', 'draft', '로그를 봅니다. 지표를 봅니다. 원인을 좁힙니다.')

  it('문장이 모두 12자 미만이어도 줄 전체를 조각으로 넣는다', () => {
    expect(expressionPieces(short)).toContain('로그를 봅니다. 지표를 봅니다. 원인을 좁힙니다.')
  })

  it('그런 줄이 산출물에 실리면 잡는다', () => {
    const leaks = findExpressionLeaks([short], [file('out/x.html', '<p>로그를 봅니다. 지표를 봅니다. 원인을 좁힙니다.</p>')])
    expect(leaks).toHaveLength(1)
  })
})

describe('findExpressionLeaks: 공백의 차이 (C9K-439)', () => {
  const piece = '장애가 나면 먼저 로그와 지표를 함께 보고 원인을 좁힙니다.'

  it('산출물에서 공백이 줄바꿈이나 여러 칸으로 바뀌어도 잡는다', () => {
    for (const body of [
      '<p>장애가 나면 먼저\n로그와 지표를 함께 보고 원인을 좁힙니다.</p>',
      '<p>장애가 나면  먼저 로그와\t지표를 함께 보고 원인을 좁힙니다.</p>',
    ]) {
      expect(findExpressionLeaks([draft], [file('out/x.html', body)])).toHaveLength(1)
    }
  })

  it('원문의 공백이 여러 칸이어도 산출물의 한 칸과 같은 것으로 본다', () => {
    const spaced = expr('w', 'draft', '장애가 나면   먼저 로그와 지표를 함께 보고 원인을 좁힙니다.')
    expect(findExpressionLeaks([spaced], [file('out/x.html', `<p>${piece}</p>`)])).toHaveLength(1)
  })

  it('발행된 문서와 비교할 때도 공백을 정규화한다', () => {
    expect(findExpressionLeaks([draft], [file('out/x', piece)], [`앞말 장애가 나면 먼저\n로그와 지표를 함께 보고 원인을 좁힙니다. 뒷말`])).toEqual([])
  })
})
