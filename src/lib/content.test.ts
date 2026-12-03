/**
 * content.ts draft 필터링 헬퍼 단위 테스트
 *
 * .velite 실데이터 대신 픽스처를 주입한다 — 실콘텐츠에 의존하면
 * 글이 추가·발행될 때마다 테스트가 깨진다.
 *
 * 핵심 계약 (frontend.md):
 * - 목록류 헬퍼는 published만 반환한다 (draft 누출 사고 이력)
 * - getAll*Slugs는 draft를 뺀다 — slug가 있으면 정적 export가 파일을 만들어 draft 주소가 200으로 열린다 (C9K-437).
 *   단 dev에서는 미리보기를 위해 draft를 넣는다. 빈 배열이면 빌드가 실패하므로 withEmptyPlaceholder가 메운다
 * - get*BySlug는 draft도 반환한다 — 호출부 이중 가드 전제
 */
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../../.velite', () => ({
  posts: [
    makePost({ slug: 'published-old', status: 'published', publishedAt: '2026-01-01' }),
    makePost({ slug: 'published-new', status: 'published', publishedAt: '2026-06-01', featured: true }),
    makePost({ slug: 'draft-post', status: 'draft', publishedAt: '2026-07-01', featured: true, category: 'backend' }),
    makePost({ slug: 'published-kotlin', status: 'published', publishedAt: '2026-03-01', category: 'backend' }),
    makePost({ slug: 'preview-post', status: 'preview', publishedAt: '2026-08-01', featured: true, category: 'backend' }),
  ],
  projects: [
    makeProject({ slug: 'live-project', draft: false, startDate: '2026-01-01', featured: true }),
    makeProject({ slug: 'draft-project', draft: true, startDate: '2026-06-01', featured: true }),
  ],
}))

// vi.mock은 호이스팅되므로 팩토리는 함수 선언식이어야 한다
function makePost(overrides: Record<string, unknown>) {
  return {
    title: `title of ${overrides.slug}`,
    summary: 'summary',
    publishedAt: '2026-01-01',
    category: 'infra',
    tags: ['tag'],
    status: 'published',
    featured: false,
    slug: 'slug',
    permalink: `/blog/${overrides.slug}`,
    toc: [],
    raw: '',
    code: '',
    ...overrides,
  }
}

function makeProject(overrides: Record<string, unknown>) {
  return {
    title: `title of ${overrides.slug}`,
    summary: 'summary',
    role: 'backend',
    techStack: ['kotlin'],
    startDate: '2026-01-01',
    status: 'completed',
    draft: false,
    featured: false,
    highlights: [],
    slug: 'slug',
    permalink: `/projects/${overrides.slug}`,
    toc: [],
    code: '',
    ...overrides,
  }
}

const {
  getAllPosts,
  getPostBySlug,
  getAllPostSlugs,
  getAllTagSlugs,
  withEmptyPlaceholder,
  EMPTY_ROUTE_PLACEHOLDER,
  getPostsByCategory,
  getFeaturedPosts,
  getAllProjects,
  getAllProjectSlugs,
  getProjectBySlug,
  getFeaturedProjects,
  isVisible,
} = await import('./content')

describe('Post 헬퍼 — published 필터링', () => {
  it('getAllPosts는 draft/preview를 제외하고 publishedAt 내림차순으로 반환한다', () => {
    const result = getAllPosts()
    expect(result.map((p) => p.slug)).toEqual(['published-new', 'published-kotlin', 'published-old'])
  })

  it('getPostsByCategory는 해당 카테고리의 published만 반환한다 (preview 제외)', () => {
    const result = getPostsByCategory('backend')
    expect(result.map((p) => p.slug)).toEqual(['published-kotlin'])
  })

  it('getFeaturedPosts는 featured여도 draft/preview면 제외한다', () => {
    const result = getFeaturedPosts()
    expect(result.map((p) => p.slug)).toEqual(['published-new'])
  })
})

describe('Post 헬퍼 — generateStaticParams/상세 조회 계약', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('getAllPostSlugs는 production에서 draft를 빼고 published와 preview만 반환한다 (draft 주소에 파일이 없어야 404)', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const slugs = getAllPostSlugs()
    expect(slugs).not.toContain('draft-post')
    expect(slugs).toContain('preview-post')
    expect(slugs).toHaveLength(4)
  })

  it('getAllPostSlugs는 development에서 draft도 포함한다 (dev 미리보기)', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(getAllPostSlugs()).toContain('draft-post')
    expect(getAllPostSlugs()).toHaveLength(5)
  })

  it('withEmptyPlaceholder는 비었을 때만 자리표시를 채운다 (빈 배열이면 output:export 빌드 실패)', () => {
    expect(withEmptyPlaceholder([])).toEqual([EMPTY_ROUTE_PLACEHOLDER])
    expect(withEmptyPlaceholder(['a'])).toEqual(['a'])
  })

  it('getAllTagSlugs는 보이는 글의 태그만 반환한다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getAllTagSlugs()).toEqual(['tag'])
  })

  it('getPostBySlug는 draft도 반환한다 — 호출부에서 이중 가드 필수', () => {
    expect(getPostBySlug('draft-post')?.status).toBe('draft')
    expect(getPostBySlug('none')).toBeUndefined()
  })

  it('getPostBySlug는 preview도 반환한다 (호출부가 상태별로 분기 렌더링한다)', () => {
    expect(getPostBySlug('preview-post')?.status).toBe('preview')
  })
})

describe('isVisible — dev draft 미리보기 / build draft 차단', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('published 포스트는 환경과 무관하게 항상 보인다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(isVisible({ status: 'published' })).toBe(true)
    vi.stubEnv('NODE_ENV', 'development')
    expect(isVisible({ status: 'published' })).toBe(true)
  })

  it('development에서는 draft도 보인다 (미리보기)', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(isVisible({ status: 'draft' })).toBe(true)
  })

  it('production(next build)에서는 draft가 보이지 않는다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(isVisible({ status: 'draft' })).toBe(false)
  })

  it('getAllPosts는 development에서 draft와 preview를 포함해 반환한다', () => {
    vi.stubEnv('NODE_ENV', 'development')
    const result = getAllPosts()
    expect(result.map((p) => p.slug)).toEqual([
      'preview-post',
      'draft-post',
      'published-new',
      'published-kotlin',
      'published-old',
    ])
  })

  it('getAllPosts는 production에서 draft를 제외한다 (기존 계약)', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const result = getAllPosts()
    expect(result.map((p) => p.slug)).toEqual(['published-new', 'published-kotlin', 'published-old'])
  })
})

describe('Project 헬퍼', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('getAllProjects는 draft를 제외한다', () => {
    expect(getAllProjects().map((p) => p.slug)).toEqual(['live-project'])
  })

  it('getFeaturedProjects는 featured여도 draft면 제외한다', () => {
    expect(getFeaturedProjects().map((p) => p.slug)).toEqual(['live-project'])
  })

  it('getAllProjectSlugs는 production에서 draft를 뺀다', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(getAllProjectSlugs()).toEqual(['live-project'])
  })

  it('getAllProjectSlugs는 development에서 draft도 포함한다 (없으면 dev 상세가 404 대신 500)', () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(getAllProjectSlugs()).toEqual(['live-project', 'draft-project'])
  })

  it('getProjectBySlug는 draft도 반환한다 — 호출부에서 가드 필수', () => {
    expect(getProjectBySlug('draft-project')?.draft).toBe(true)
  })
})
