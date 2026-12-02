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
