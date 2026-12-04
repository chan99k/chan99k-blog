import { describe, it, expect } from 'vitest'
import {
  BUNDLE_KEY,
  BUNDLE_TOKEN_LIMIT,
  planCorpus,
  planPublicCorpus,
} from '../workers/interview/scripts/corpus-plan.mjs'

const posts = [
  { slug: 'pub', status: 'published', raw: '발행 본문' },
  { slug: 'pre', status: 'preview', raw: '미리보기 본문' },
  { slug: 'dra', status: 'draft', raw: '초안 본문' },
]

describe('planCorpus: 면접관의 글 본문 (공개 경계는 status: published 하나)', () => {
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

  it('posts: 가 아닌 키(페르소나, public:)는 지우지 않는다', () => {
    expect(planCorpus(posts, ['persona:default', 'posts:pub', 'public:bundle']).del).toEqual([])
  })

  it('본문이 없는 발행글은 빈 글자로 올린다', () => {
    expect(planCorpus([{ slug: 'x', status: 'published' }], []).put).toEqual([{ key: 'posts:x', body: '' }])
  })
})

/** velite 산출물 모양의 픽스처. draft 쪽 글자에는 모두 "초안" 을 넣어 묶음에 새어 들어갔는지 한 번에 찾는다 */
const doc = (slug, status, extra = {}) => ({
  slug,
  status,
  title: `${status === 'published' ? '발행' : '초안'} 제목 ${slug}`,
  summary: `${status === 'published' ? '발행' : '초안'} 요약`,
  permalink: `/blog/${slug}`,
  sections: [{ id: 'intro', title: status === 'published' ? '들어가며' : '초안 섹션' }],
  paragraphs: [{ id: 'p-intro-1', section: 'intro', text: status === 'published' ? '발행 문단' : '초안 문단' }],
  ...extra,
})

const input = {
  posts: [doc('pub', 'published', { project: 'giftify' }), doc('dra', 'draft'), doc('pre', 'preview')],
  projects: [
    { ...doc('giftify', 'published'), permalink: '/projects/giftify' },
    { ...doc('secret', 'draft'), draft: true, permalink: '/projects/secret' },
  ],
  faqs: [
    { slug: 'fp', status: 'published', question: '발행 질문?', answerText: '발행 답', chip: true, order: 1 },
    { slug: 'fd', status: 'draft', question: '초안 질문?', answerText: '초안 답', chip: true, order: 2 },
  ],
  expressions: [
    { slug: 'ep', status: 'published', raw: '\n발행 표현\n', approvedAt: '2026-12-01' },
    { slug: 'ed', status: 'draft', raw: '\n초안 표현\n', approvedAt: '2026-12-02' },
  ],
}

describe('planPublicCorpus: 채팅의 공개 자료 (C9K-432 끝 기준: draft 자료가 모델 묶음에 없다)', () => {
  const plan = planPublicCorpus(input, [])
  const bodies = plan.put.map((p) => p.body).join('\n')

  it('업로드 목록 어디에도 draft 와 preview 의 글자가 없다', () => {
    expect(bodies).not.toContain('초안')
  })

  it('키는 묶음 하나와 발행된 문서마다 하나다', () => {
    expect(plan.put.map((p) => p.key)).toEqual([BUNDLE_KEY, 'public:doc:project:giftify', 'public:doc:post:pub'])
  })

  it('묶음은 발행된 FAQ, 승인 표현, 글과 프로젝트 목록을 담고 토큰 수를 잰다', () => {
    const bundle = JSON.parse(plan.put[0].body)
    expect(bundle.v).toBe(1)
    expect(bundle.faqs.map((f) => f.slug)).toEqual(['fp'])
    expect(bundle.expressions).toEqual([{ slug: 'ep', text: '발행 표현', approvedAt: '2026-12-01' }])
    expect(bundle.docs.map((d) => `${d.kind}:${d.slug}`)).toEqual(['project:giftify', 'post:pub'])
    expect(bundle.docs[1].project).toBe('giftify')
    expect(bundle.tokens).toBe(plan.tokens)
    expect(plan.tokens).toBeGreaterThan(0)
  })

  it('묶음에는 글의 문단 본문과 섹션 목록이 없다(도구로 가져온다)', () => {
    expect(plan.put[0].body).not.toContain('발행 문단')
    expect(plan.put[0].body).not.toContain('들어가며')
    expect(plan.put[2].body).toContain('발행 문단')
  })

  it('발행되지 않은 프로젝트를 가리키는 글은 프로젝트 연결을 빼고 올린다', () => {
    const p = planPublicCorpus({ posts: [doc('x', 'published', { project: 'secret' })], projects: input.projects }, [])
    expect(JSON.parse(p.put[0].body).docs.find((d) => d.slug === 'x').project).toBeUndefined()
  })

  it('draft 로 내렸거나 없어진 public: 키를 지우고, 다른 접두사는 건드리지 않는다', () => {
    const p = planPublicCorpus(input, ['public:bundle', 'public:doc:post:dra', 'public:doc:post:gone', 'posts:pub', 'persona:default'])
    expect(p.del).toEqual(['public:doc:post:dra', 'public:doc:post:gone'])
  })

  it('묶음이 상한을 넘으면 던진다(업로드 전에 멈춘다)', () => {
    const big = [{ slug: 'big', status: 'published', question: '큰 질문?', answerText: '가'.repeat(BUNDLE_TOKEN_LIMIT + 1) }]
    expect(() => planPublicCorpus({ posts: [], faqs: big }, [])).toThrow(/상한/)
  })
})
