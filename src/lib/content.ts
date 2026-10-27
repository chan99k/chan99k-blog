/**
 * Velite 빌드 결과를 읽고 필터링/정렬하는 컨텐츠 헬퍼 함수
 *
 * - Post 함수는 status === 'published'인 항목만 반환 (preview/draft 둘 다 제외)
 * - Post는 publishedAt 기준 내림차순 정렬
 * - 타입은 .velite/index.d.ts에서 재수출
 */

import { posts, projects, type Post, type Project } from '../../.velite'

// ─────────────────────────────────────────────────────────────
// 타입 재수출
// ─────────────────────────────────────────────────────────────

export type { Post, Project }

// ─────────────────────────────────────────────────────────────
// 상수
// ─────────────────────────────────────────────────────────────

/**
 * 블로그 카테고리 (velite.config.ts CATEGORIES와 동기화)
 */
export const CATEGORIES = [
  'spring',
  'kotlin',
  'java',
  'architecture',
  'payment',
  'security',
  'infra',
  'frontend',
  'cs',
  'algorithm',
  'retro',
] as const

export type Category = (typeof CATEGORIES)[number]

// ─────────────────────────────────────────────────────────────
// draft 가시성
// ─────────────────────────────────────────────────────────────

/**
 * 포스트가 이 환경에서 보여야 하는지 판단한다.
 *
 * - `next build`(production)에서는 published만 보인다 — 기존 계약 그대로.
 * - `next dev`(development)에서는 draft도 미리보기로 보인다. 글감 57편이
 *   거의 전부 draft 상태로 이관됐는데, 매번 published로 바꿔가며 확인할 수
 *   없어 로컬 작성 중 미리보기가 필요하다.
 *
 * 호출부는 이 함수 하나만 보고 판단한다 — process.env.NODE_ENV를 직접
 * 비교하는 코드를 흩뿌리지 않는다.
 */
export function isVisible(post: Pick<Post, 'status'>): boolean {
  if (post.status === 'published') return true
  return process.env.NODE_ENV === 'development'
}

// ─────────────────────────────────────────────────────────────
// Post 헬퍼
// ─────────────────────────────────────────────────────────────

/**
 * 모든 "보이는" 포스트를 publishedAt 내림차순으로 반환
 * (production: published만 / development: draft 포함)
 */
export function getAllPosts() {
  return posts
    .filter((post) => isVisible(post))
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * slug로 포스트를 찾아 반환 (preview/draft 포함)
 *
 * @param slug - 포스트 slug
 * @returns 포스트 또는 undefined
 */
export function getPostBySlug(slug: string) {
  return posts.find((post) => post.slug === slug)
}

/**
 * 모든 포스트를 반환 (preview/draft 포함). generateStaticParams 전용
 *
 * output: export 모드에서 generateStaticParams가 빈 배열을 반환하면
 * Next.js 16이 빌드 에러를 발생시키므로, slug 생성에는 draft도 포함한다.
 * 실제 렌더링 시점에 status를 다시 확인해 draft→notFound(), preview→준비 중 안내로 처리.
 */
export function getAllPostSlugs() {
  return posts.map((post) => post.slug)
}

/**
 * 카테고리별 포스트 목록 (발행된 것만, publishedAt 내림차순)
 *
 * @param category - 카테고리 (spring/kotlin/java/infra/algorithm/retro)
 * @returns 해당 카테고리의 발행된 포스트 배열
 */
export function getPostsByCategory(category: Category) {
  return posts
    .filter((post) => isVisible(post) && post.category === category)
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * 태그별 포스트 목록 (보이는 것만, publishedAt 내림차순)
 */
export function getPostsByTag(tag: string) {
  return posts
    .filter((post) => isVisible(post) && post.tags.includes(tag))
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * 모든 태그 목록(중복 제거) — generateStaticParams 전용, draft 포함.
 *
 * output: export에서 빈 배열 반환 시 빌드가 실패하므로(frontend.md), 실제
 * published 태그가 0개여도(지금 상태) draft의 태그로 라우트를 만들어 둔다.
 * 렌더링은 getPostsByTag로 다시 가드한다.
 */
export function getAllTagSlugs() {
  return Array.from(new Set(posts.flatMap((post) => post.tags)))
}

/**
 * 인기 태그 — 보이는 포스트 기준 등장 빈도 내림차순 상위 N개
 */
export function getPopularTags(limit = 10) {
  const counts = new Map<string, number>()
  for (const post of posts) {
    if (!isVisible(post)) continue
    for (const tag of post.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([tag, count]) => ({ tag, count }))
}

/**
 * featured = true인 포스트 목록 (보이는 것만, publishedAt 내림차순)
 */
export function getFeaturedPosts() {
  return posts
    .filter((post) => isVisible(post) && post.featured === true)
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * 같은 프로젝트에 속한 다른 포스트 (보이는 것만, publishedAt 내림차순)
 */
export function getPostsByProject(projectSlug: string, excludeSlug?: string) {
  return posts
    .filter(
      (post) => isVisible(post) && post.project === projectSlug && post.slug !== excludeSlug,
    )
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * 같은 분야(카테고리)의 다른 글 — 보이는 것만, 최대 limit개
 */
export function getRelatedPostsByCategory(category: Category, excludeSlug: string, limit = 5) {
  return getPostsByCategory(category)
    .filter((post) => post.slug !== excludeSlug)
    .slice(0, limit)
}

// ─────────────────────────────────────────────────────────────
// Project 헬퍼
// ─────────────────────────────────────────────────────────────

/**
 * 모든 프로젝트를 startDate 내림차순으로 반환 (draft 제외)
 */
export function getAllProjects() {
  return [...projects]
    .filter((project) => !project.draft)
    .sort((a, b) => {
      return new Date(b.startDate).getTime() - new Date(a.startDate).getTime()
    })
}

/**
 * 모든 프로젝트 slug 반환 (draft 포함) — generateStaticParams 전용
 *
 * output: export 모드에서 generateStaticParams가 빈 배열을 반환하면
 * Next.js 16이 빌드 에러를 발생시키므로, slug 생성에는 draft도 포함한다.
 */
export function getAllProjectSlugs() {
  return projects.map((project) => project.slug)
}

/**
 * slug로 프로젝트를 찾아 반환
 *
 * @param slug - 프로젝트 slug
 * @returns 프로젝트 또는 undefined
 */
export function getProjectBySlug(slug: string) {
  return projects.find((project) => project.slug === slug)
}

/**
 * featured = true인 프로젝트 목록 (draft 제외, startDate 내림차순)
 */
export function getFeaturedProjects() {
  return [...projects]
    .filter((project) => !project.draft && project.featured === true)
    .sort((a, b) => {
      return new Date(b.startDate).getTime() - new Date(a.startDate).getTime()
    })
}
