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
  'infra',
  'backend',
  'frontend',
  'cs',
  'security',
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
 * 주소가 있어야 하는 글의 slug. generateStaticParams 전용 (C9K-437)
 *
 * - production(next build): published + preview. draft는 뺀다. 정적 export는 여기 있는
 *   slug마다 `out/blog/<slug>.html`과 `<slug>/` RSC 조각을 만든다. draft를 넣으면
 *   notFound()로 404 안내를 그려도 상태 코드는 200이고, 파일이 있다는 것만으로 draft slug가
 *   주소로 확인된다. 빼면 파일이 없어 Worker(`not_found_handling = "404-page"`)가
 *   없는 주소와 똑같이 404.html을 404로 준다.
 * - development(next dev): draft도 넣는다. 로컬 미리보기(isVisible)와 같은 기준이다.
 *
 * 결과가 비면 output: export가 빌드를 거부하므로 호출부는 withEmptyPlaceholder()를 거친다.
 * 상세 페이지의 렌더링/메타데이터 가드(draft → notFound)는 dev 때문에 그대로 둔다.
 */
export function getAllPostSlugs() {
  return posts.filter((post) => post.status !== 'draft' || isVisible(post)).map((post) => post.slug)
}

/**
 * generateStaticParams가 비면 output: export가 빌드를 거부한다("is missing generateStaticParams()").
 * 보이는 항목이 0건인 때(글이 전부 draft인 지금)만 자리표시 slug 하나를 채워 빌드를 통과시킨다.
 * 자리표시 산출물은 postbuild의 scripts/prune-placeholder.mjs가 out/에서 지운다.
 * 이 값은 그 스크립트와 같아야 한다 (check-draft-leak.mjs가 남은 것이 없는지 검사한다).
 */
export const EMPTY_ROUTE_PLACEHOLDER = '_none'

export function withEmptyPlaceholder(slugs: string[]): string[] {
  return slugs.length > 0 ? slugs : [EMPTY_ROUTE_PLACEHOLDER]
}

/**
 * 카테고리별 포스트 목록 (발행된 것만, publishedAt 내림차순)
 *
 * @param category - 카테고리 (infra/backend/frontend/cs/security/retro)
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
 * 주소가 있어야 하는 태그 목록(중복 제거). generateStaticParams 전용 (C9K-437)
 *
 * 보이는 글(getPostsByTag와 같은 isVisible 기준)의 태그만 뽑는다. draft에만 달린 태그가
 * 주소로 확인되면 안 된다. 비면 withEmptyPlaceholder()를 거친다.
 */
export function getAllTagSlugs() {
  return Array.from(new Set(posts.filter((post) => isVisible(post)).flatMap((post) => post.tags)))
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
 * 같은 시리즈의 글 (보이는 것만, 읽는 순서대로)
 *
 * 순서: seriesOrder 오름차순(없는 글은 번호 붙은 글 뒤) -> publishedAt 오름차순 -> slug.
 * production 에서는 published 만 들어가므로 draft 글의 제목이 시리즈 목록으로 새지 않는다.
 */
export function getSeriesPosts(series: string) {
  return posts
    .filter((post) => isVisible(post) && post.series === series)
    .sort((a, b) => {
      const orderA = a.seriesOrder ?? Number.POSITIVE_INFINITY
      const orderB = b.seriesOrder ?? Number.POSITIVE_INFINITY
      if (orderA !== orderB) return orderA - orderB
      const dateDiff = new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
      if (dateDiff !== 0) return dateDiff
      return a.slug.localeCompare(b.slug)
    })
}

/**
 * 글이 속한 시리즈의 목록과 앞글, 뒷글. 시리즈가 없거나 이 글이 목록에 없으면(안 보이는 글) null
 *
 * index 는 0부터다. prev 는 읽는 순서상 앞 글, next 는 뒤 글이다.
 */
export function getSeriesNav(post: Pick<Post, 'slug' | 'series'>) {
  if (!post.series) return null
  const items = getSeriesPosts(post.series)
  const index = items.findIndex((item) => item.slug === post.slug)
  if (index === -1) return null
  return {
    name: post.series,
    posts: items,
    index,
    prev: items[index - 1] ?? null,
    next: items[index + 1] ?? null,
  }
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
 * 주소가 있어야 하는 프로젝트 slug. generateStaticParams 전용 (C9K-437)
 *
 * production은 draft를 뺀다(글과 같은 이유). development는 draft도 넣는다. 상세 페이지가
 * draft를 notFound()로 처리하는데, dev에서 slug가 빠져 있으면 404가 아니라
 * "missing param in generateStaticParams" 500이 나기 때문이다. 비면 withEmptyPlaceholder()를 거친다.
 */
export function getAllProjectSlugs() {
  return projects
    .filter((project) => !project.draft || process.env.NODE_ENV === 'development')
    .map((project) => project.slug)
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
