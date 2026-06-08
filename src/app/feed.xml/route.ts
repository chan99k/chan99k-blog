/**
 * RSS 2.0 피드 생성 Route Handler
 *
 * output: 'export' 모드에서는 빌드 타임에 정적 XML 파일로 pre-render됨.
 * 모든 발행된 포스트를 publishedAt 내림차순으로 제공.
 */

export const dynamic = 'force-static'

import { getAllPosts } from '@/lib/content'
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  SITE_AUTHOR,
} from '@/lib/metadata'

/**
 * RFC 2822 형식 날짜 문자열로 변환
 * 예: "Mon, 08 Jun 2026 12:00:00 GMT"
 */
function toRFC2822(isoDate: string): string {
  return new Date(isoDate).toUTCString()
}

/**
 * XML 특수문자 이스케이프
 */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function GET() {
  const posts = getAllPosts()

  // lastBuildDate: 가장 최근 포스트의 publishedAt 또는 현재 시각
  const lastBuildDate = posts.length > 0
    ? toRFC2822(posts[0].publishedAt)
    : new Date().toUTCString()

  const items = posts
    .map((post) => {
      const link = `${SITE_URL}${post.permalink}`
      return `
    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${link}</link>
      <description><![CDATA[${post.summary}]]></description>
      <pubDate>${toRFC2822(post.publishedAt)}</pubDate>
      <guid isPermaLink="true">${link}</guid>
    </item>`
    })
    .join('')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE_NAME)}</title>
    <link>${SITE_URL}</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>ko</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link href="${SITE_URL}/feed.xml" rel="self" type="application/rss+xml" />${items}
  </channel>
</rss>`

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  })
}
