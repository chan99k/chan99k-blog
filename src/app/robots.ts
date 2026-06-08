export const dynamic = 'force-static'

import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/metadata'

/**
 * robots.txt 생성 함수
 *
 * SSG 빌드 시점에 실행되어 robots.txt를 생성한다.
 * - 모든 크롤러에게 모든 경로 허용
 * - sitemap.xml 위치 명시
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
