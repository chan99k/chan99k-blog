/**
 * metadata.ts 메타 생성 단위 테스트
 *
 * 1순위 회귀: generate*Metadata(undefined)가 defaultMetadata로 폴백하는지 —
 * 누락 시 draft의 제목·요약이 404 페이지 OG 메타로 누출된다 (2026-07-10 실사고).
 */
import { describe, it, expect } from 'vitest'
import {
  createMetadata,
  generatePostMetadata,
  generateProjectMetadata,
  defaultMetadata,
  SITE_NAME,
  SITE_URL,
} from './metadata'
import type { Post, Project } from './content'

const draftPost = {
  title: '비밀 draft 제목',
  summary: '비밀 draft 요약',
  permalink: '/blog/secret-draft',
  publishedAt: '2026-07-01',
  tags: ['spring'],
  status: 'draft',
} as unknown as Post

const draftProject = {
  title: '비밀 draft 프로젝트',
  summary: '비밀 요약',
  permalink: '/projects/secret',
  startDate: '2026-07-01',
  techStack: ['kotlin'],
  draft: true,
} as unknown as Project

describe('draft 누출 가드 — undefined 폴백 (2026-07-10 실사고 회귀)', () => {
  it('generatePostMetadata(undefined)는 defaultMetadata를 반환한다', () => {
    expect(generatePostMetadata(undefined)).toBe(defaultMetadata)
  })

  it('generateProjectMetadata(undefined)는 defaultMetadata를 반환한다', () => {
    expect(generateProjectMetadata(undefined)).toBe(defaultMetadata)
  })

  it('defaultMetadata에는 콘텐츠 고유 정보가 없다 (사이트 기본값만)', () => {
    expect(defaultMetadata.title).toBe(SITE_NAME)
    expect(defaultMetadata.openGraph?.url).toBe(`${SITE_URL}/`)
  })
})

describe('createMetadata', () => {
  it('사이트명이 아닌 제목에는 "| 사이트명" 접미사를 붙인다', () => {
    const meta = createMetadata({ title: '글 제목', description: 'd' })
    expect(meta.title).toBe(`글 제목 | ${SITE_NAME}`)
  })

  it('canonical과 OG url은 SITE_URL 기준 절대 경로다', () => {
    const meta = createMetadata({ title: 't', description: 'd', path: '/blog/x' })
    expect(meta.alternates?.canonical).toBe(`${SITE_URL}/blog/x`)
    expect(meta.openGraph?.url).toBe(`${SITE_URL}/blog/x`)
  })

  it('이미지 미지정 시 기본 OG 이미지로 폴백한다', () => {
    const meta = createMetadata({ title: 't', description: 'd' })
    const images = meta.openGraph?.images as Array<{ url: string }>
    expect(images[0].url).toBe(`${SITE_URL}/og.png`)
  })
})

describe('generatePostMetadata / generateProjectMetadata — 정상 매핑', () => {
  it('post의 제목·요약·permalink·발행일이 article 메타로 매핑된다', () => {
    const meta = generatePostMetadata(draftPost)
    expect(meta.title).toBe(`비밀 draft 제목 | ${SITE_NAME}`)
    expect(meta.description).toBe('비밀 draft 요약')
    expect(meta.openGraph?.url).toBe(`${SITE_URL}/blog/secret-draft`)
    expect(meta.openGraph).toMatchObject({ type: 'article', publishedTime: '2026-07-01' })
  })

  it('project의 techStack이 OG tags로 매핑된다', () => {
    const meta = generateProjectMetadata(draftProject)
    expect(meta.openGraph).toMatchObject({ tags: ['kotlin'] })
  })
})

describe('generatePostMetadata, preview 상태 (2026-10-27 설계)', () => {
  const previewPost = {
    title: '준비 중 글 제목',
    summary: '준비 중 글 요약',
    permalink: '/blog/preview-post',
    publishedAt: '2026-10-01',
    tags: ['spring'],
    status: 'preview',
  } as unknown as Post

  const publishedPost = {
    title: '발행 글 제목',
    summary: '발행 글 요약',
    permalink: '/blog/published-post',
    publishedAt: '2026-10-01',
    tags: ['spring'],
    status: 'published',
  } as unknown as Post

  it('preview 글은 제목/요약을 노출하되 noindex를 붙인다', () => {
    const meta = generatePostMetadata(previewPost)
    expect(meta.title).toBe(`준비 중 글 제목 | ${SITE_NAME}`)
    expect(meta.description).toBe('준비 중 글 요약')
    expect(meta.robots).toMatchObject({ index: false, follow: true })
  })

  it('preview 글은 링크 체커가 구분할 수 있도록 chan99k:status=preview 메타를 붙인다', () => {
    const meta = generatePostMetadata(previewPost)
    expect(meta.other).toMatchObject({ 'chan99k:status': 'preview' })
  })

  it('published 글은 noindex가 없고 chan99k:status=published 메타를 붙인다', () => {
    const meta = generatePostMetadata(publishedPost)
    expect(meta.robots).toBeUndefined()
    expect(meta.other).toMatchObject({ 'chan99k:status': 'published' })
  })
})
