import { describe, it, expect } from 'vitest'
import { findFaqLeaks, faqPieces } from './faq-leak.mjs'

const faq = (slug, status, question, blocks) => ({ slug, status, question, blocks })
const text = (v) => ({ t: 'text', v })
const cite = (n) => ({ t: 'cite', n })
const file = (path, body) => ({ path, body })

const draft = faq('d', 'draft', '초안 질문입니다 길게', [
  [text('4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'), cite(1), text('.')],
])

describe('faqPieces', () => {
  it('질문과 답의 글자 조각을 돌려주고 번호 칩과 짧은 조각은 뺀다', () => {
    expect(faqPieces(draft)).toEqual(['초안 질문입니다 길게', '4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'])
  })
})

describe('findFaqLeaks (draft FAQ 누출 검사)', () => {
  it('정상: draft 글자가 산출물에 없으면 통과한다', () => {
    expect(findFaqLeaks([draft], [file('out/a.json', '{"faqs":[]}')])).toEqual([])
  })

  it('번호 칩이 낀 답 문단도 잡는다(칩 앞뒤로 쪼개져 실린다)', () => {
    const body = '{"blocks":[[{"t":"text","v":"4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다"},{"t":"cite","n":1},{"t":"text","v":"."}]]}'
    const leaks = findFaqLeaks([draft], [file('out/faq.json', body)])
    expect(leaks).toHaveLength(1)
    expect(leaks[0]).toMatch(/faq:d.*out\/faq\.json/)
  })

  it('JSON 에 이스케이프된 따옴표가 든 질문도 잡는다', () => {
    const q = faq('q', 'draft', '"멱등성"은 어떻게 보장했나요?', [])
    const body = JSON.stringify({ question: q.question })
    expect(findFaqLeaks([q], [file('out/faq.json', body)])).toHaveLength(1)
  })

  it('HTML 이스케이프된 따옴표가 든 질문도 잡는다', () => {
    const q = faq('q', 'draft', '"멱등성"은 어떻게 보장했나요?', [])
    expect(findFaqLeaks([q], [file('out/a.html', '&quot;멱등성&quot;은 어떻게 보장했나요?')])).toHaveLength(1)
  })

  it('발행된 FAQ 가 같은 글자를 쓰면 그쪽 것이라 누출로 세지 않는다', () => {
    const published = faq('p', 'published', '발행 질문입니다 길게', [[text('4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다')]])
    const body = '4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'
    expect(findFaqLeaks([draft, published], [file('out/a.html', body)])).toEqual([])
  })

  it('발행된 FAQ 는 검사하지 않는다', () => {
    const published = faq('p', 'published', '발행 질문입니다 길게', [])
    expect(findFaqLeaks([published], [file('out/a.html', '발행 질문입니다 길게')])).toEqual([])
  })
})
