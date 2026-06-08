export const dynamic = 'force-static'

import type { MetadataRoute } from 'next'
import { getAllPosts, getAllProjects } from '@/lib/content'
import { SITE_URL } from '@/lib/metadata'

/**
 * 사이트맵 생성 함수
 *
 * SSG 빌드 시점에 실행되어 sitemap.xml을 생성한다.
 * - 정적 페이지: /, /about-me, /blog, /projects
 * - 동적 페이지: 모든 발행된 블로그 포스트, 모든 프로젝트
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const posts = getAllPosts()
  const projects = getAllProjects()

  // 정적 페이지 URL
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/about-me`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/blog`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/projects`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ]

  // 블로그 포스트 URL
  const postRoutes: MetadataRoute.Sitemap = posts.map((post) => ({
    url: `${SITE_URL}${post.permalink}`,
    lastModified: new Date(post.updatedAt || post.publishedAt),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }))

  // 프로젝트 URL
  const projectRoutes: MetadataRoute.Sitemap = projects.map((project) => ({
    url: `${SITE_URL}${project.permalink}`,
    lastModified: new Date(project.endDate || project.startDate),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }))

  return [...staticRoutes, ...postRoutes, ...projectRoutes]
}
