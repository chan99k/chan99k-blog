import { describe, it, expect } from 'vitest'
import { planCorpus } from '../workers/interview/scripts/corpus-plan.mjs'

const posts = [
  { slug: 'pub', status: 'published', raw: '발행 본문' },
  { slug: 'pre', status: 'preview', raw: '미리보기 본문' },
  { slug: 'dra', status: 'draft', raw: '초안 본문' },
]

describe('planCorpus (공개 경계는 status: published 하나)', () => {
  it('발행글만 올린다', () => {
    expect(planCorpus(posts, []).put).toEqual([{ key: 'posts:pub', body: '발행 본문' }])
  })

  it('draft 와 preview 는 업로드 목록에 없다', () => {
    const keys = planCorpus(posts, []).put.map((p) => p.key)
    expect(keys).not.toContain('posts:dra')
    expect(keys).not.toContain('posts:pre')
  })

  it('draft 로 내린 글이 KV 에 남아 있으면 지운다', () => {
    expect(planCorpus(posts, ['posts:pub', 'posts:dra']).del).toEqual(['posts:dra'])
  })

  it('slug 가 바뀌어 더는 없는 글의 키를 지운다', () => {
    expect(planCorpus(posts, ['posts:pub', 'posts:old-slug']).del).toEqual(['posts:old-slug'])
  })

  it('posts: 가 아닌 키(페르소나 등)는 지우지 않는다', () => {
    expect(planCorpus(posts, ['persona:default', 'posts:pub']).del).toEqual([])
  })

  it('본문이 없는 발행글은 빈 글자로 올린다', () => {
    expect(planCorpus([{ slug: 'x', status: 'published' }], []).put).toEqual([{ key: 'posts:x', body: '' }])
  })
})

describe('planCorpus: FAQ (공개 경계는 status: published 하나)', () => {
  const faqs = [
    { slug: 'pub', status: 'published', question: '발행 질문?', answerText: '발행 답' },
    { slug: 'dra', status: 'draft', question: '초안 질문?', answerText: '초안 답' },
  ]

  it('발행된 FAQ 만 올린다. 본문은 질문과 답이다', () => {
    expect(planCorpus([], [], faqs).put).toEqual([{ key: 'faq:pub', body: '발행 질문?\n\n발행 답' }])
  })

  it('draft FAQ 는 업로드 목록에 없다', () => {
    const keys = planCorpus(posts, [], faqs).put.map((p) => p.key)
    expect(keys).not.toContain('faq:dra')
    const bodies = planCorpus(posts, [], faqs).put.map((p) => p.body).join('\n')
    expect(bodies).not.toContain('초안 질문')
    expect(bodies).not.toContain('초안 답')
  })

  it('draft 로 내렸거나 없어진 FAQ 가 KV 에 남아 있으면 지운다', () => {
    expect(planCorpus([], ['faq:pub', 'faq:dra', 'faq:gone'], faqs).del).toEqual(['faq:dra', 'faq:gone'])
  })

  it('글 키와 FAQ 키는 서로의 삭제 대상이 되지 않는다', () => {
    const plan = planCorpus(posts, ['posts:pub', 'faq:pub'], faqs)
    expect(plan.del).toEqual([])
  })

  it('FAQ 를 넘기지 않아도 글만 계획한다', () => {
    expect(planCorpus(posts, ['faq:old']).del).toEqual(['faq:old'])
  })
})

describe('planCorpus: 승인된 표현 (C9K-430, 공개 경계는 status: published 하나)', () => {
  const expressions = [
    { slug: 'pub', status: 'published', raw: '\n발행한 표현 문단\n' },
    { slug: 'dra', status: 'draft', raw: '\n아직 draft 인 표현 문단\n' },
  ]

  it('발행된 표현만 올리고 본문은 승인한 문단이다', () => {
    expect(planCorpus([], [], [], expressions).put).toEqual([{ key: 'expr:pub', body: '발행한 표현 문단' }])
  })

  it('draft 표현은 업로드 목록에 없고, KV 에 남아 있으면 지운다', () => {
    const plan = planCorpus([], ['expr:pub', 'expr:dra'], [], expressions)
    expect(plan.put.map((p) => p.body).join('\n')).not.toContain('draft 인 표현')
    expect(plan.del).toEqual(['expr:dra'])
  })

  it('글과 FAQ 키는 표현의 삭제 대상이 되지 않는다', () => {
    expect(planCorpus(posts, ['posts:pub', 'expr:pub'], [], expressions).del).toEqual([])
  })
})
