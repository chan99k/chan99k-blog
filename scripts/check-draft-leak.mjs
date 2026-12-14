#!/usr/bin/env node
/**
 * draft 누출 스모크 — 빌드 산출물(out/)에 draft 콘텐츠가 새지 않았는지 검사한다.
 *
 * 배경: 2026-07-10 draft 제목·요약이 404 페이지 OG 메타로 누출된 실사고.
 * frontend-testing.md의 수동 grep 절차를 자동화한 것으로, postbuild에서
 * 자동 실행된다 (npm run build = 커밋 전 필수 → 커밋마다 이 검사를 통과).
 *
 * 검사 항목 (draft = posts.status === 'draft', projects.draft === true):
 *   1. out/ 전체 텍스트 산출물에 draft의 title/summary가 등장하지 않는다
 *   2. draft 주소의 산출물(`<slug>.html`, `.txt`, `<slug>/`)이 아예 없다 (C9K-437, 아래 9번)
 *   3. sitemap.xml / feed.xml에 draft 슬러그가 없다
 *
 * preview 추가 (2026-10-27, career 리포 블로그-준비중-상태-설계.md B안):
 * preview는 draft와 목적이 다르다. 제목/요약은 공개해도 되는 200 페이지이고,
 * 본문만 새면 안 된다. 그래서 draft 검사(제목/요약/404 타이틀)를 그대로 재사용하지
 * 않고 별도 검사를 둔다:
 *   4. out/ 전체 텍스트 산출물에 preview의 본문(raw)이 등장하지 않는다
 *   5. sitemap.xml / feed.xml에 preview 슬러그가 없다
 *   6. preview 페이지에 noindex 메타가 있다
 *
 * FAQ 추가 (2026-12-02, C9K-428): 공개 경계는 FAQ 도 status: published 하나다.
 *   7. out/ 전체 텍스트 산출물에 draft FAQ 의 질문과 답의 글자 조각(12자 이상)이 등장하지 않는다
 *      (번호 칩이 낀 문단은 산출물에서 칩을 경계로 쪼개져 실리므로 조각 단위로 찾는다.
 *       발행된 FAQ 나 발행된 문서(글, 프로젝트 소개)에 이미 있는 글자는 누출로 세지 않는다.
 *       한계와 이유는 faq-leak.mjs)
 *
 * 승인된 표현 추가 (2026-12-03, C9K-430): 공개 경계는 표현도 status: published 하나다.
 *   8. out/ 전체 텍스트 산출물에 draft 표현(content/expressions/)의 본문 줄(12자 이상)이 등장하지 않는다
 *      (지금은 표현을 그리는 화면이 없어 늘 통과한다. 로직은 expression-leak.mjs)
 *
 * draft 주소 추가 (2026-12-03, C9K-437): draft 글의 주소를 열면 화면은 404 안내인데 상태 코드가 200이었다.
 *   정적 export가 draft slug마다 파일을 만들었기 때문이다. 이제 draft 의 주소는 산출물이 없어야 한다.
 *   9. draft 글/프로젝트의 주소 아래에 파일이 없다. draft 에만 달린 태그 페이지도 없다.
 *      자리표시(prune-placeholder.mjs 가 지운다)가 남아 있지도 않다. 로직은 route-leak.mjs
 *
 * 숨긴 글의 이미지 추가 (C9K-416): 글 옆 이미지는 velite 가 status 와 상관없이 out/static/ 에 복사한다.
 *   11. draft, preview 등 숨긴 콘텐츠만 가리키는 이미지 파일과 공개 콘텐츠가 가리키지 않는 out/static/ 파일이 out/ 에 없다(prune-placeholder.mjs 가 지운다). 로직은 asset-leak.mjs
 *
 * 첫 화면 장면의 문구 추가 (C9K-435): 문구가 프로젝트 파일의 scene 으로 옮겨 갔다.
 *   10. draft 이거나 showOnLanding 이 false 이거나 장면 구성(SCENES)이 없는 프로젝트의 scene 문구(12자 이상)가
 *       out/ 에 없다(C9K-447). 로직은 scene-leak.mjs
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { findFaqLeaks, publishedTexts } from './faq-leak.mjs'
import { findExpressionLeaks } from './expression-leak.mjs'
import { findRouteLeaks } from './route-leak.mjs'
import { LANDING_HTML, composedSlugsFromLanding, findSceneLeaks, isHiddenScene, sceneStrings } from './scene-leak.mjs'
import { PLACEHOLDER } from './prune-placeholder.mjs'
import { assetRefsOf, findAssetLeaks, readCollections } from './asset-leak.mjs'

const OUT = 'out'
const TEXT_EXT = /\.(html|txt|xml|json|js|rss)$/

if (!existsSync(OUT) || !existsSync('.velite/posts.json')) {
  console.error('[draft-leak] out/ 또는 .velite/ 가 없습니다 — npm run build 이후에 실행하세요')
  process.exit(1)
}

const posts = JSON.parse(readFileSync('.velite/posts.json', 'utf8'))
const projects = JSON.parse(readFileSync('.velite/projects.json', 'utf8'))

const drafts = [
  ...posts.filter((p) => p.status === 'draft'),
  ...projects.filter((p) => p.draft === true),
].map((p) => ({ title: p.title, summary: p.summary ?? p.description ?? '', slug: p.slug, permalink: p.permalink }))

const previews = posts
  .filter((p) => p.status === 'preview')
  .map((p) => ({ title: p.title, summary: p.summary ?? '', slug: p.slug, permalink: p.permalink, raw: p.raw ?? '' }))

const faqs = existsSync('.velite/faq.json') ? JSON.parse(readFileSync('.velite/faq.json', 'utf8')) : []
const draftFaqs = faqs.filter((f) => f.status !== 'published')
const expressions = existsSync('.velite/expressions.json')
  ? JSON.parse(readFileSync('.velite/expressions.json', 'utf8'))
  : []
const draftExpressions = expressions.filter((e) => e.status !== 'published')

// 구성으로 그린 장면은 첫 화면 산출물의 표식으로 안다(C9K-455). 첫 화면이 없으면 빌드가 잘못된 것이다
if (!existsSync(LANDING_HTML)) {
  console.error(`[draft-leak] ${LANDING_HTML} 가 없습니다 — 장면 구성을 확인할 수 없습니다`)
  process.exit(1)
}
const composedScenes = new Set(composedSlugsFromLanding(readFileSync(LANDING_HTML, 'utf8')))
const hiddenScenes = projects.filter((p) => isHiddenScene(p, composedScenes) && sceneStrings(p.scene).length > 0)

if (
  drafts.length === 0 &&
  previews.length === 0 &&
  draftFaqs.length === 0 &&
  draftExpressions.length === 0 &&
  hiddenScenes.length === 0
) {
  console.log('[draft-leak] draft/preview 콘텐츠 없음, 검사 스킵')
  process.exit(0)
}

// HTML 이스케이프 변형까지 잡기 위해 원문과 escape 버전 모두 탐색한다
const escapeHtml = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
   .replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
const needles = (s) => [...new Set([s, escapeHtml(s)])].filter((n) => n.length > 0)

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : TEXT_EXT.test(name) ? [p] : []
  })

// 디렉터리를 포함한 모든 경로(out/ 기준 상대, POSIX). RSC 조각은 `<slug>/` 아래에 실린다
const walkAll = (dir, base = '') =>
  readdirSync(dir).flatMap((name) => {
    const rel = base ? `${base}/${name}` : name
    return statSync(join(dir, name)).isDirectory() ? [rel, ...walkAll(join(dir, name), rel)] : [rel]
  })

const files = walk(OUT).map((p) => ({ path: p, body: readFileSync(p, 'utf8') }))
const leaks = []

for (const d of drafts) {
  // 1. title/summary 전수 스캔 — 어느 산출물에도 없어야 한다
  for (const field of ['title', 'summary']) {
    for (const needle of needles(d[field])) {
      for (const f of files) {
        if (f.body.includes(needle)) leaks.push(`[${d.slug}] ${field} 노출: ${f.path}`)
      }
    }
  }

  // 2. draft 주소의 산출물은 9번에서 경로로 검사한다 (파일이 없어야 Worker가 404.html 을 404 로 준다)

  // 3. sitemap/feed에 슬러그가 없어야 한다
  for (const xml of ['sitemap.xml', 'feed.xml']) {
    const p = join(OUT, xml)
    if (existsSync(p) && readFileSync(p, 'utf8').includes(d.slug)) leaks.push(`[${d.slug}] 슬러그 노출: ${p}`)
  }
}

for (const p of previews) {
  // 4. 본문(raw) 전문이 out/ 어디에도 없어야 한다. preview는 title/summary는 공개되지만 본문은 아니다
  if (p.raw) {
    for (const needle of needles(p.raw)) {
      for (const f of files) {
        if (f.body.includes(needle)) leaks.push(`[${p.slug}] preview 본문 노출: ${f.path}`)
      }
    }
  }

  // 5. sitemap/feed에 슬러그가 없어야 한다
  for (const xml of ['sitemap.xml', 'feed.xml']) {
    const xmlPath = join(OUT, xml)
    if (existsSync(xmlPath) && readFileSync(xmlPath, 'utf8').includes(p.slug)) {
      leaks.push(`[${p.slug}] preview 슬러그가 ${xml}에 노출: ${xmlPath}`)
    }
  }

  // 6. preview 페이지는 실제 200 페이지여야 하며 noindex 메타가 있어야 한다
  const page = [`${OUT}${p.permalink}.html`, `${OUT}${p.permalink}/index.html`].find(existsSync)
  if (!page) {
    leaks.push(`[${p.slug}] preview 페이지 산출물 없음 (${OUT}${p.permalink}.html), 라우트 생성 확인 필요`)
  } else if (!/noindex/.test(readFileSync(page, 'utf8'))) {
    leaks.push(`[${p.slug}] preview 페이지에 noindex 메타가 없음 (${page})`)
  }
}

// 9. 경로로 찾는다. 내용이 아니라 파일이 있다는 것 자체가 누출이다 (C9K-437)
const allPaths = walkAll(OUT)
const publishedTags = new Set(posts.filter((p) => p.status === 'published').flatMap((p) => p.tags))
const hiddenTags = [...new Set(posts.filter((p) => p.status !== 'published').flatMap((p) => p.tags))].filter(
  (t) => !publishedTags.has(t)
)
leaks.push(...findRouteLeaks(allPaths, drafts, hiddenTags, PLACEHOLDER))

// 7. 글자 조각 단위로 찾는다. 로직과 이유는 faq-leak.mjs
leaks.push(...findFaqLeaks(faqs, files, publishedTexts(posts, projects)))

// 8. 같은 방식으로 draft 표현을 찾는다. 발행된 FAQ 의 글자도 공개된 글자로 친다
const publicFaqTexts = faqs.filter((f) => f.status === 'published').flatMap((f) => [f.question, f.answerText ?? ''])
leaks.push(...findExpressionLeaks(expressions, files, [...publishedTexts(posts, projects), ...publicFaqTexts]))

// 10. 숨긴 장면(draft, showOnLanding false, 장면 구성 없음)의 문구. 로직과 이유는 scene-leak.mjs
leaks.push(...findSceneLeaks(projects, files, composedScenes, publishedTexts(posts, projects)))

// 11. 숨긴 콘텐츠만 가리키는 이미지 파일. 로직과 이유는 asset-leak.mjs
for (const ref of findAssetLeaks(OUT, assetRefsOf(readCollections()))) leaks.push(`공개 글이 가리키지 않는 이미지 노출: ${OUT}${ref}`)

if (leaks.length > 0) {
  console.error(`[draft-leak] FAIL — ${leaks.length}건 누출:`)
  for (const l of [...new Set(leaks)]) console.error(`  - ${l}`)
  process.exit(1)
}

console.log(
  `[draft-leak] OK: draft ${drafts.length}건, preview ${previews.length}건, draft FAQ ${draftFaqs.length}건, draft 표현 ${draftExpressions.length}건, 숨긴 장면 ${hiddenScenes.length}건, 산출물 ${files.length}개 파일 검사 통과`
)
