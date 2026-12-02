/**
 * 채팅바의 프리셋 칩과 미리 쓴 답. 빌드 때 한 번 만든 정적 JSON 이다(search-index.json/route.ts 와 같은 방식).
 *
 * 이 JSON 이 익명 방문자가 받는 답의 전부다. 모델도 `/api/*` 도 거치지 않는다(ADR-036).
 * draft FAQ 는 production 빌드에 싣지 않는다. scripts/check-draft-leak.mjs 가 out/ 에서 한 번 더 검사한다.
 */
export const dynamic = 'force-static'

import { posts } from '../../../.velite'
import { faq } from '@/lib/faqData'
import { buildFaqPayload } from '@/lib/faqPayload'

export async function GET() {
  const includeDrafts = process.env.NODE_ENV === 'development'
  return Response.json(buildFaqPayload(faq, posts, includeDrafts))
}
