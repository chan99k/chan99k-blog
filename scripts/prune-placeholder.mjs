#!/usr/bin/env node
/**
 * 자리표시 라우트 산출물 제거 (C9K-437)
 *
 * 보이는 글/태그/프로젝트가 0건이면 generateStaticParams가 비어 output: export 빌드가 실패한다.
 * 그래서 src/lib/content.ts의 withEmptyPlaceholder()가 자리표시 slug 하나를 채운다.
 * 그 라우트는 notFound()를 그리는 껍데기라 상태 코드 200인 파일이 되므로, 빌드 직후 지운다.
 * 지운 뒤에는 그 주소도 없는 주소와 같게 404.html을 404로 받는다.
 *
 * 숨긴 콘텐츠(draft, preview)만 가리키는 이미지도 out/ 에서 지운다(C9K-416, 로직은 asset-leak.mjs).
 *
 * postbuild에서 check-draft-leak.mjs보다 먼저 돈다. 값은 content.ts의 EMPTY_ROUTE_PLACEHOLDER와 같아야 한다.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLACEHOLDER_PARENTS } from './route-leak.mjs'
import { assetRefsOf, pruneHiddenAssets, readCollections } from './asset-leak.mjs'

export const PLACEHOLDER = '_none'

/** @returns {string[]} 지운 경로 */
export function prunePlaceholder(outDir, placeholder = PLACEHOLDER) {
  const removed = []
  for (const parent of PLACEHOLDER_PARENTS) {
    const dir = join(outDir, parent)
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      if (name === placeholder || name.startsWith(`${placeholder}.`)) {
        rmSync(join(dir, name), { recursive: true, force: true })
        removed.push(`${parent}/${name}`)
      }
    }
  }
  return removed
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const removed = prunePlaceholder('out')
  console.log(`[prune-placeholder] ${removed.length}건 제거${removed.length ? ': ' + removed.join(', ') : ''}`)
  const assets = pruneHiddenAssets('out', assetRefsOf(readCollections()))
  console.log(`[prune-placeholder] 숨긴 글과 남은 복사본의 이미지 ${assets.length}건 제거${assets.length ? ': ' + assets.join(', ') : ''}`)
}
