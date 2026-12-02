/** 기계가 읽는 공개 문서 목록(C9K-406 결정 11). 빌드 때 한 번 만든다 */
export const dynamic = 'force-static'

import { posts, projects } from '../../../.velite'
import { faq } from '@/lib/faqData'
import { buildLlmsTxt } from '@/lib/llms'
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/metadata'

export async function GET() {
  const body = buildLlmsTxt({
    siteUrl: SITE_URL,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    posts,
    projects,
    faqs: faq,
  })
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
