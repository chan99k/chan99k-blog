/**
 * 셸의 메뉴 패널(분류, 프로젝트별 글, 목차, 관련 글)이 쓰는 정적 JSON. search-index.json/route.ts, feed.xml/route.ts와 같은 패턴 —
 * output: 'export'에서 Route Handler는 빌드타임 1회만 실행된다.
 *
 * 왜 이 파일이 필요한가: 셸은 pathname에 반응해야 해서 전부 클라이언트
 * 컴포넌트다. 클라이언트 컴포넌트가 `@/lib/content`(= .velite의 posts/projects
 * 원본 배열)를 직접 import하면, isVisible로 "걸러서 렌더"해도 **원본 배열 전체가
 * 이미 JS 청크에 문자열로 박힌 뒤**이므로 draft title/summary가 그대로 번들에
 * 노출된다 — scripts/check-draft-leak.mjs가 실제로 이걸 잡아냈다(97건).
 * 여기서 서버(빌드타임)에만 걸러 안전한 필드만 내려주면, 클라이언트는
 * fetch로 받은 "이미 안전한" JSON만 다룬다.
 */
export const dynamic = 'force-static'

import { posts, projects } from '../../../.velite'
import { isVisible } from '@/lib/content'

export async function GET() {
  const safePosts = posts.filter((post) => isVisible(post)).map((post) => ({
    slug: post.slug,
    title: post.title,
    category: post.category,
    tags: post.tags,
    project: post.project,
    permalink: post.permalink,
    publishedAt: post.publishedAt,
    readingTime: post.readingTime,
    status: post.status,
    toc: post.toc,
  }))

  const safeProjects = projects
    .filter((project) => !project.draft)
    .map((project) => ({
      slug: project.slug,
      title: project.title,
      permalink: project.permalink,
      toc: project.toc,
    }))

  return Response.json({ posts: safePosts, projects: safeProjects })
}
