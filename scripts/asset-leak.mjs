/**
 * 숨긴 콘텐츠의 이미지 파일 (C9K-416)
 *
 * 글 옆에 둔 이미지(`![설명](./그림.png)`)는 velite 가 `public/static/` 에 복사하고 본문의 주소를 `/static/그림-해시.png` 로 바꾼다.
 * 복사는 글의 status 를 보지 않으므로 draft, preview 글의 이미지도 `out/static/` 에 실려 나간다.
 * `public/images/` 에 두고 절대 주소로 건 이미지도 같다. 그래서 숨긴 콘텐츠만 가리키는 이미지를 빌드 직후 out/ 에서 지우고
 * (prune-placeholder.mjs), check-draft-leak.mjs 가 남지 않았는지 본다.
 *
 * 공개 여부는 check-draft-leak.mjs 와 같다: 글은 status published 만, 프로젝트는 draft 가 아니면, FAQ 와 표현은 published 만 공개다.
 * preview 글은 본문이 비공개라 이미지도 숨긴다. 공개 콘텐츠도 가리키는 이미지는 남긴다.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const ASSET_REF = /\/(?:static|images)\/[^"'\s)\\?#]+/g

/** 항목(글, 프로젝트 등)의 모든 필드에서 이미지 주소를 모은다. 본문(code), 커버 이미지가 모두 들어 있다 */
export function assetRefs(item) {
  return new Set(JSON.stringify(item).match(ASSET_REF) ?? [])
}

/** 숨긴 콘텐츠만 가리키는 이미지 주소. 공개 콘텐츠가 함께 가리키면 빠진다 */
export function hiddenAssets({ posts = [], projects = [], faqs = [], expressions = [] }) {
  const visible = []
  const hidden = []
  for (const p of posts) (p.status === 'published' ? visible : hidden).push(p)
  for (const p of projects) (p.draft === true ? hidden : visible).push(p)
  for (const f of faqs) (f.status === 'published' ? visible : hidden).push(f)
  for (const e of expressions) (e.status === 'published' ? visible : hidden).push(e)

  const shown = new Set(visible.flatMap((i) => [...assetRefs(i)]))
  const result = new Set()
  for (const item of hidden) for (const ref of assetRefs(item)) if (!shown.has(ref)) result.add(ref)
  return [...result].sort()
}

/** .velite/ 의 컬렉션을 읽는다. 없는 컬렉션은 빈 목록이다 */
export function readCollections(veliteDir = '.velite') {
  const read = (name) => {
    const path = join(veliteDir, `${name}.json`)
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
  }
  return { posts: read('posts'), projects: read('projects'), faqs: read('faq'), expressions: read('expressions') }
}

/** out/ 에 남은 숨긴 이미지 주소 */
export function findAssetLeaks(outDir, refs) {
  return refs.filter((ref) => existsSync(join(outDir, ref)))
}

/** @returns {string[]} 지운 주소 */
export function pruneHiddenAssets(outDir, refs) {
  const removed = findAssetLeaks(outDir, refs)
  for (const ref of removed) rmSync(join(outDir, ref), { force: true })
  return removed
}
