import { describe, it, expect } from 'vitest'
import { BUNDLE_KEY, planCorpus, planPublicUpload } from '../workers/interview/scripts/corpus-plan.mjs'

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

// 무엇을 담을지(공개 경계, 묶음 상한)는 워커 도메인의 buildPublicCorpus 가 정하고 워커 테스트(test/public-corpus.test.ts)가 본다.
// 업로드는 빌드가 낸 파일의 키를 쓰고 남은 키를 지우기만 한다
const corpus = {
  tokens: 10,
  entries: [
    { key: 'public:bundle', value: { v: 1, tokens: 10, docs: [], faqs: [], expressions: [], about: [] } },
    { key: 'public:doc:post:pub', value: { v: 1, kind: 'post', slug: 'pub' } },
  ],
}

describe('planPublicUpload: 채팅의 공개 자료는 빌드가 낸 키를 쓰고 지우기만 한다', () => {
  it('파일의 키를 모두 순서대로 쓴다. 본문은 값의 JSON 이다', () => {
    const { put } = planPublicUpload(corpus, [])
    expect(put.map((p) => p.key)).toEqual([BUNDLE_KEY, 'public:doc:post:pub'])
    expect(JSON.parse(put[1].body)).toEqual(corpus.entries[1].value)
  })

  it('draft 로 내렸거나 없어진 public: 키를 지우고, 다른 접두사는 건드리지 않는다', () => {
    const { del } = planPublicUpload(corpus, [
      'public:bundle',
      'public:doc:post:dra',
      'public:doc:post:gone',
      'posts:pub',
      'persona:default',
    ])
    expect(del).toEqual(['public:doc:post:dra', 'public:doc:post:gone'])
  })

  it('파일이 비었거나 모양이 아니면 던진다(KV 를 건드리기 전에 멈춘다)', () => {
    expect(() => planPublicUpload(undefined, [])).toThrow(/npm run build/)
    expect(() => planPublicUpload({ tokens: 0, entries: [] }, [])).toThrow(/npm run build/)
    expect(() => planPublicUpload({ tokens: 0, entries: [{ key: 'posts:x', value: {} }] }, [])).toThrow(/public:/)
    expect(() => planPublicUpload({ tokens: 0, entries: [corpus.entries[1]] }, [])).toThrow(/public:bundle/)
  })
})
