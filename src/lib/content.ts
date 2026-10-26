/**
 * Velite 빌드 결과를 읽고 필터링/정렬하는 컨텐츠 헬퍼 함수
 *
 * - Post 함수는 status === 'published'인 항목만 반환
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
// Post 헬퍼
// ─────────────────────────────────────────────────────────────

/**
 * 모든 발행된 포스트를 publishedAt 내림차순으로 반환
 */
export function getAllPosts() {
  return posts
    .filter((post) => post.status === 'published')
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * slug로 포스트를 찾아 반환 (draft 포함)
 *
 * @param slug - 포스트 slug
 * @returns 포스트 또는 undefined
 */
export function getPostBySlug(slug: string) {
  return posts.find((post) => post.slug === slug)
}

/**
 * 모든 포스트를 반환 (draft 포함) — generateStaticParams 전용
 *
 * output: export 모드에서 generateStaticParams가 빈 배열을 반환하면
 * Next.js 16이 빌드 에러를 발생시키므로, slug 생성에는 draft도 포함한다.
 * 실제 렌더링 시점에 draft 여부를 다시 확인해 notFound()로 처리.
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
    .filter((post) => post.status === 'published' && post.category === category)
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
}

/**
 * featured = true인 포스트 목록 (발행된 것만, publishedAt 내림차순)
 */
export function getFeaturedPosts() {
  return posts
    .filter((post) => post.status === 'published' && post.featured === true)
    .sort((a, b) => {
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
    })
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
