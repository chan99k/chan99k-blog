/**
 * 시리즈 헬퍼(getSeriesPosts, getSeriesNav) 단위 테스트
 *
 * 계약:
 * - production 에서는 published 글만 시리즈 목록에 든다. draft 글 제목이 시리즈 상자로 새면 안 된다
 * - 순서는 seriesOrder 오름차순, 번호 없는 글은 그 뒤에 publishedAt 오름차순
 * - 안 보이는 글이나 시리즈 없는 글은 null
 */
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../.velite', () => ({
  posts: [
    makePost({ slug: 'part-2', series: 'jpa', seriesOrder: 2, publishedAt: '2026-01-01' }),
    makePost({ slug: 'part-1', series: 'jpa', seriesOrder: 1, publishedAt: '2026-03-01' }),
    makePost({ slug: 'extra-late', series: 'jpa', publishedAt: '2026-05-01' }),
    makePost({ slug: 'extra-early', series: 'jpa', publishedAt: '2026-04-01' }),
    makePost({ slug: 'part-3-draft', series: 'jpa', seriesOrder: 3, status: 'draft' }),
    makePost({ slug: 'other-series', series: 'redis', seriesOrder: 1 }),
    makePost({ slug: 'no-series' }),
  ],
  projects: [],
}))

function makePost(overrides: Record<string, unknown>) {
  return {
    title: `title of ${overrides.slug}`,
    summary: 'summary',
    publishedAt: '2026-01-01',
    category: 'backend',
    tags: ['tag'],
    status: 'published',
    featured: false,
    permalink: `/blog/${overrides.slug}`,
    ...overrides,
  }
}

const { getSeriesPosts, getSeriesNav, getPostBySlug } = await import('./content')

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('getSeriesPosts', () => {
  it('번호 순서대로, 번호 없는 글은 뒤에 날짜 순으로 놓고 production 에서는 draft 를 뺀다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getSeriesPosts('jpa').map((p) => p.slug)).toEqual(['part-1', 'part-2', 'extra-early', 'extra-late'])
  })

  it('development 에서는 draft 도 미리보기로 넣는다', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(getSeriesPosts('jpa').map((p) => p.slug)).toEqual([
      'part-1',
      'part-2',
      'part-3-draft',
      'extra-early',
      'extra-late',
    ])
  })
})

describe('getSeriesNav', () => {
  it('앞글과 뒷글, 위치를 돌려준다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const nav = getSeriesNav(getPostBySlug('part-2')!)
    expect(nav?.name).toBe('jpa')
    expect(nav?.index).toBe(1)
    expect(nav?.prev?.slug).toBe('part-1')
    expect(nav?.next?.slug).toBe('extra-early')
  })

  it('처음과 끝 글은 한쪽이 null 이다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getSeriesNav(getPostBySlug('part-1')!)?.prev).toBeNull()
    expect(getSeriesNav(getPostBySlug('extra-late')!)?.next).toBeNull()
  })

  it('시리즈가 없거나 이 환경에서 안 보이는 글이면 null 이다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getSeriesNav(getPostBySlug('no-series')!)).toBeNull()
    expect(getSeriesNav(getPostBySlug('part-3-draft')!)).toBeNull()
  })

  it('다른 시리즈의 글은 섞이지 않는다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getSeriesNav(getPostBySlug('other-series')!)?.posts.map((p) => p.slug)).toEqual(['other-series'])
  })
})
