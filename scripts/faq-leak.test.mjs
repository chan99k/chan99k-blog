import { describe, it, expect } from 'vitest'
import { findFaqLeaks, faqPieces, publishedTexts, MIN_PIECE } from './faq-leak.mjs'

const faq = (slug, status, question, blocks) => ({ slug, status, question, blocks })
const text = (v) => ({ t: 'text', v })
const cite = (n) => ({ t: 'cite', n })
const file = (path, body) => ({ path, body })

const draft = faq('d', 'draft', '초안 질문입니다 아주 길게 씁니다', [
  [text('4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'), cite(1), text('.')],
])

describe('faqPieces', () => {
  it('최소 길이는 12자다', () => {
    expect(MIN_PIECE).toBe(12)
  })

  it('질문과 답의 글자 조각을 돌려주고 번호 칩과 짧은 조각은 뺀다', () => {
    expect(faqPieces(draft)).toEqual(['초안 질문입니다 아주 길게 씁니다', '4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'])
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
    const published = faq('p', 'published', '발행 질문입니다 아주 길게 씁니다', [[text('4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다')]])
    const body = '4인 팀에서 백엔드를 맡아 결제, 지갑, 인증 모듈을 전담했다'
    expect(findFaqLeaks([draft, published], [file('out/a.html', body)])).toEqual([])
  })

  it('발행된 FAQ 는 검사하지 않는다', () => {
    const published = faq('p', 'published', '발행 질문입니다 아주 길게 씁니다', [])
    expect(findFaqLeaks([published], [file('out/a.html', '발행 질문입니다 아주 길게 씁니다')])).toEqual([])
  })
})

describe('findFaqLeaks: 발행된 문서의 글자와 겹치는 조각은 누출이 아니다', () => {
  const docs = ['Giftify 는 결제와 지갑 차감이 중복 실행되지 않게 하는 문제를 풀었다. 그리고 으로 정리했다.']

  it('draft FAQ 의 조각이 발행된 문서 본문에 이미 있으면 통과한다', () => {
    const f = faq('d', 'draft', '질문입니다 길게 씁니다', [[text('결제와 지갑 차감이 중복 실행되지 않게 하는 문제를 풀었다')]])
    const body = '결제와 지갑 차감이 중복 실행되지 않게 하는 문제를 풀었다'
    expect(findFaqLeaks([f], [file('out/projects/giftify.html', body)], docs)).toEqual([])
  })

  it('draft FAQ 에만 있는 조각은 발행 문서가 따로 있어도 실패한다', () => {
    const f = faq('d', 'draft', '질문입니다 길게 씁니다', [[text('오직 초안에만 있는 문장입니다 정말로')]])
    const leaks = findFaqLeaks([f], [file('out/faq.json', '오직 초안에만 있는 문장입니다 정말로')], docs)
    expect(leaks).toHaveLength(1)
  })

  it('끝말만 바꾼 재현: 발행 문서와 겹치는 짧은 끝조각은 누출이 아니다', () => {
    const f = faq('d', 'draft', '질문입니다 길게 씁니다', [[text('Giftify 는 결제와 지갑 차감이 중복 실행되지 않게 하는 문제를 풀었다. 그리고 으로 정리했다.')]])
    const body = 'Giftify 는 결제와 지갑 차감이 중복 실행되지 않게 하는 문제를 풀었다. 그리고 으로 정리했다.'
    expect(findFaqLeaks([f], [file('out/projects/giftify.html', body)], docs)).toEqual([])
  })

  it('실패 문구에 어느 FAQ 의 어느 조각이 어느 파일에서 나왔는지 적는다', () => {
    const f = faq('my-faq', 'draft', '질문입니다 길게 씁니다', [])
    const [leak] = findFaqLeaks([f], [file('out/x/y.json', '질문입니다 길게 씁니다')])
    expect(leak).toContain('faq:my-faq')
    expect(leak).toContain('질문입니다 길게 씁니다')
    expect(leak).toContain('out/x/y.json')
  })
})

describe('findFaqLeaks: 이스케이프 변형', () => {
  it('HTML 안의 RSC 페이로드처럼 JSON 이 두 번 이스케이프된 따옴표도 잡는다', () => {
    const q = faq('q', 'draft', '"멱등성"은 어떻게 보장했나요?', [])
    const once = JSON.stringify(q.question).slice(1, -1)
    const twice = JSON.stringify(once).slice(1, -1)
    expect(twice).toContain('\\\\\\"')
    expect(findFaqLeaks([q], [file('out/a.html', `self.__next_f.push([1,"${twice}"])`)])).toHaveLength(1)
  })
})

describe('publishedTexts', () => {
  it('발행된 글과 공개 프로젝트의 제목, 요약, 문단 글자를 모으고 draft 는 뺀다', () => {
    const texts = publishedTexts(
      [
        { status: 'published', title: '발행 제목', summary: '발행 요약', paragraphs: [{ text: '발행 문단' }] },
        { status: 'draft', title: '초안 제목', summary: '초안 요약', paragraphs: [{ text: '초안 문단' }] },
      ],
      [
        { draft: false, title: '공개 프로젝트', summary: '프로젝트 요약', highlights: ['하이라이트'], paragraphs: [{ text: '프로젝트 문단' }] },
        { draft: true, title: '숨긴 프로젝트', summary: '숨김 요약', paragraphs: [{ text: '숨긴 문단' }] },
      ],
    )
    const all = texts.join('\n')
    for (const t of ['발행 제목', '발행 요약', '발행 문단', '공개 프로젝트', '프로젝트 요약', '하이라이트', '프로젝트 문단']) expect(all).toContain(t)
    for (const t of ['초안 제목', '초안 요약', '초안 문단', '숨긴 프로젝트', '숨김 요약', '숨긴 문단']) expect(all).not.toContain(t)
  })
  it('preview 글은 공개인 제목과 요약만 모으고 본문 문단은 뺀다', () => {
    const texts = publishedTexts(
      [
        {
          status: 'preview',
          title: '준비 중인 글 제목',
          summary: '준비 중인 글 요약',
          role: '역할',
          tags: ['태그'],
          paragraphs: [{ text: '아직 공개하지 않은 본문 문단' }],
        },
      ],
      [],
    )
    expect(texts).toEqual(['준비 중인 글 제목', '준비 중인 글 요약'])
  })
})

describe('findFaqLeaks: preview 글의 공개 글자', () => {
  const preview = {
    status: 'preview',
    title: '멱등성 키로 중복 결제를 막은 이야기',
    summary: '결제 요청이 두 번 와도 한 번만 처리되게 만든 과정을 정리한다',
    paragraphs: [{ text: '이 문단은 preview 라서 아직 공개되지 않은 본문이다' }],
  }
  const docTexts = publishedTexts([preview], [])

  it('draft FAQ 가 preview 글의 제목이나 요약을 쓰면 누출로 세지 않는다(오탐 방지)', () => {
    const f = faq('d', 'draft', '멱등성 키로 중복 결제를 막은 이야기', [[text('결제 요청이 두 번 와도 한 번만 처리되게 만든 과정을 정리한다')]])
    const files = [file('out/blog/idem.html', `<h1>${preview.title}</h1><p>${preview.summary}</p>`)]
    expect(findFaqLeaks([f], files, docTexts)).toEqual([])
  })

  it('draft FAQ 가 preview 글의 본문을 옮겨 쓰고 그 글자가 산출물에 있으면 여전히 잡는다', () => {
    const f = faq('d', 'draft', '질문입니다 길게 씁니다', [[text('이 문단은 preview 라서 아직 공개되지 않은 본문이다')]])
    const files = [file('out/faq.json', '이 문단은 preview 라서 아직 공개되지 않은 본문이다')]
    expect(findFaqLeaks([f], files, docTexts)).toHaveLength(1)
  })
})
