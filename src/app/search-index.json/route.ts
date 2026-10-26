/**
 * 검색 인덱스 JSON 정적 Route Handler
 *
 * output: 'export' 모드에서는 빌드 타임에 정적 JSON 파일로 pre-render됨
 * (feed.xml/route.ts와 동일한 패턴 — Next.js 16 static export는 GET만, 빌드타임 1회 실행).
 *
 * draft는 production 빌드에 절대 포함하지 않는다 — NODE_ENV === 'development'일 때만
 * (next dev 미리보기) draft를 포함해, 작성 중인 글도 로컬에서 검색으로 확인할 수 있게 한다.
 * scripts/check-draft-leak.mjs가 out/ 산출물 전체(json 포함)에서 draft title/summary
 * 노출을 검사하므로, 여기서 잘못 포함시키면 빌드가 실패한다.
 */

export const dynamic = 'force-static'

import { posts, projects } from '../../../.velite'
import { buildSearchIndex } from '@/lib/search'

export async function GET() {
  const includeDrafts = process.env.NODE_ENV === 'development'
  const index = buildSearchIndex(posts, projects, includeDrafts)

  return Response.json(index)
}
