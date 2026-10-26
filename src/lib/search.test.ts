/**
 * search.ts 단위 테스트
 *
 * .velite 실데이터를 쓰지 않는다 — buildSearchIndex/search는 순수 함수라
 * Post/Project 모양의 픽스처만 넘기면 된다 (content.test.ts의 makePost 패턴과 동일).
 */
import { describe, it, expect } from 'vitest'
import { buildSearchIndex, search, stripMarkdown, type SearchDoc } from './search'
import type { Post, Project } from '../../.velite'

function makePost(overrides: Partial<Post> & { slug: string }): Post {
  return {
    title: `title of ${overrides.slug}`,
    summary: 'summary',
    publishedAt: '2026-01-01',
    category: 'spring',
    tags: ['tag'],
    status: 'published',
    featured: false,
    slug: overrides.slug,
    permalink: `/blog/${overrides.slug}`,
    toc: [],
    raw: '',
    code: '',
    readingTime: 1,
    wordCount: 1,
    ...overrides,
  } as Post
}

function makeProject(overrides: Partial<Project> & { slug: string }): Project {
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
    slug: overrides.slug,
    permalink: `/projects/${overrides.slug}`,
    toc: [],
    code: '',
    ...overrides,
  } as Project
}

describe('stripMarkdown', () => {
  it('코드펜스를 통째로 제거한다', () => {
    const result = stripMarkdown('본문 전 ```kotlin\nval x = 1\n``` 본문 후')
    expect(result).not.toContain('val x')
    expect(result).toContain('본문 전')
    expect(result).toContain('본문 후')
  })

  it('인라인 코드와 링크/이미지 마크업을 걷어내고 텍스트만 남긴다', () => {
    const result = stripMarkdown('`inline` 그리고 [링크텍스트](https://example.com) 그리고 ![대체텍스트](img.png)')
    expect(result).not.toContain('inline')
    expect(result).not.toContain('https://example.com')
    expect(result).toContain('링크텍스트')
    expect(result).toContain('대체텍스트')
  })

  it('헤딩/강조 마크업 기호와 공백을 접는다', () => {
    const result = stripMarkdown('#   제목\n\n\n**굵게**   텍스트')
    expect(result).not.toMatch(/\s{2,}/)
    expect(result).not.toContain('#')
    expect(result).not.toContain('*')
  })

  it('4000자를 넘으면 자른다', () => {
    const long = 'a'.repeat(5000)
    expect(stripMarkdown(long).length).toBeLessThanOrEqual(4000)
  })
})

describe('buildSearchIndex — draft 가시성', () => {
  const posts = [
    makePost({ slug: 'published-post', status: 'published' }),
    makePost({ slug: 'draft-post', status: 'draft' }),
  ]
  const projects = [
    makeProject({ slug: 'live-project', draft: false }),
    makeProject({ slug: 'draft-project', draft: true }),
  ]

  it('includeDrafts=false이면 draft 포스트/프로젝트를 제외한다 (프로덕션 기본값)', () => {
    const index = buildSearchIndex(posts, projects, false)
    const slugs = index.map((d) => d.slug)
    expect(slugs).toContain('published-post')
    expect(slugs).toContain('live-project')
    expect(slugs).not.toContain('draft-post')
    expect(slugs).not.toContain('draft-project')
  })

  it('includeDrafts=true이면 draft도 포함하고 isDraft 플래그를 단다 (next dev 미리보기 전용)', () => {
    const index = buildSearchIndex(posts, projects, true)
    const draftDoc = index.find((d) => d.slug === 'draft-post')
    const liveDoc = index.find((d) => d.slug === 'published-post')
    expect(draftDoc?.isDraft).toBe(true)
    expect(liveDoc?.isDraft).toBe(false)
    expect(index.map((d) => d.slug)).toContain('draft-project')
  })

  it('post는 kind:post, project는 kind:project로 태그된다', () => {
    const index = buildSearchIndex(posts, projects, true)
    expect(index.find((d) => d.slug === 'published-post')?.kind).toBe('post')
    expect(index.find((d) => d.slug === 'live-project')?.kind).toBe('project')
  })
})

describe('search — 기본 동작', () => {
  const index: SearchDoc[] = buildSearchIndex(
    [
      makePost({
        slug: 'idempotency',
        title: 'Spring 결제 멱등성 처리',
        summary: '중복 요청을 막는 방법',
        tags: ['spring', 'payment'],
        category: 'payment',
        raw: '결제 재시도 시 중복 결제를 막기 위해 idempotency key를 사용했다',
      }),
      makePost({
        slug: 'unrelated',
        title: '전혀 다른 글',
        summary: '상관없는 요약',
        tags: ['kotlin'],
        category: 'kotlin',
        raw: '이 글은 검색어와 무관한 내용을 담고 있다',
      }),
    ],
    [],
    false,
  )

  it('빈 질의는 빈 결과를 돌려준다', () => {
    expect(search(index, '', 10)).toEqual([])
    expect(search(index, '   ', 10)).toEqual([])
  })

  it('대소문자를 무시한 부분 문자열 매칭을 한다', () => {
    const hits = search(index, 'SPRING', 10)
    expect(hits.map((h) => h.doc.slug)).toContain('idempotency')
  })

  it('여러 토큰은 AND로 매칭된다 — 모두 등장해야 히트한다', () => {
    const hits = search(index, '결제 멱등성', 10)
    expect(hits.map((h) => h.doc.slug)).toEqual(['idempotency'])
  })

  it('한 토큰이라도 전혀 등장하지 않으면 제외한다', () => {
    const hits = search(index, '결제 존재하지않는단어', 10)
    expect(hits).toEqual([])
  })

  it('제목 매칭이 본문/태그 매칭보다 높은 점수를 받는다', () => {
    const titleOnly = buildSearchIndex(
      [
        makePost({ slug: 'title-hit', title: '유니크키워드', summary: 's', tags: ['t'], raw: '' }),
        makePost({ slug: 'body-hit', title: '다른제목', summary: 's', tags: ['t'], raw: '유니크키워드' }),
      ],
      [],
      false,
    )
    const hits = search(titleOnly, '유니크키워드', 10)
    expect(hits[0].doc.slug).toBe('title-hit')
    expect(hits[0].score).toBeGreaterThan(hits[1].score)
  })

  it('limit만큼만 결과를 돌려준다', () => {
    const manyDocs = buildSearchIndex(
      Array.from({ length: 5 }, (_, i) =>
        makePost({ slug: `p${i}`, title: `공통키워드 ${i}`, summary: 's', tags: ['t'], raw: '' }),
      ),
      [],
      false,
    )
    expect(search(manyDocs, '공통키워드', 2)).toHaveLength(2)
  })

  it('특수문자가 포함된 질의도 에러 없이 처리한다 (정규식이 아니라 리터럴 매칭)', () => {
    const special = buildSearchIndex(
      [makePost({ slug: 'special', title: 'C++ (성능) 튜닝 50% 개선', summary: 's', tags: ['t'], raw: '' })],
      [],
      false,
    )
    expect(() => search(special, 'C++ (성능)', 10)).not.toThrow()
    const hits = search(special, 'C++', 10)
    expect(hits.map((h) => h.doc.slug)).toContain('special')
  })

  it('매우 긴 질의도 에러 없이 처리하고 결과를 좁힌다', () => {
    const longQuery = `결제 ${'아주긴검색어 '.repeat(200)}`
    expect(() => search(index, longQuery, 10)).not.toThrow()
    expect(search(index, longQuery, 10)).toEqual([])
  })

  it('히트에는 하이라이트 구간(titleRanges)이 포함된다', () => {
    const hits = search(index, '멱등성', 10)
    const hit = hits.find((h) => h.doc.slug === 'idempotency')
    expect(hit).toBeDefined()
    expect(hit!.titleRanges.length).toBeGreaterThan(0)
    const [start, end] = hit!.titleRanges[0]
    expect(hit!.doc.title.slice(start, end).toLowerCase()).toBe('멱등성')
  })

  it('snippet은 매칭 구간 주변 텍스트를 담고, snippetRanges 좌표가 snippet 안에서 유효하다', () => {
    const hits = search(index, '중복', 10)
    const hit = hits.find((h) => h.doc.slug === 'idempotency')
    expect(hit).toBeDefined()
    expect(hit!.snippet.length).toBeGreaterThan(0)
    for (const [s, e] of hit!.snippetRanges) {
      expect(s).toBeGreaterThanOrEqual(0)
      expect(e).toBeLessThanOrEqual(hit!.snippet.length)
    }
  })
})

describe('search — project 문서', () => {
  it('project의 highlights가 본문(text) 대체로 검색된다', () => {
    const index = buildSearchIndex(
      [],
      [
        makeProject({
          slug: 'shago',
          title: '샤고',
          summary: '프로젝트 요약',
          techStack: ['kotlin', 'spring'],
          highlights: ['결제 모듈을 처음부터 설계하고 구현했다'],
        }),
      ],
      false,
    )
    const hits = search(index, '결제 모듈', 10)
    expect(hits.map((h) => h.doc.slug)).toEqual(['shago'])
  })
})
