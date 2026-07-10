#!/usr/bin/env node
/**
 * draft 누출 스모크 — 빌드 산출물(out/)에 draft 콘텐츠가 새지 않았는지 검사한다.
 *
 * 배경: 2026-07-10 draft 제목·요약이 404 페이지 OG 메타로 누출된 실사고.
 * frontend-testing.md의 수동 grep 절차를 자동화한 것으로, postbuild에서
 * 자동 실행된다 (npm run build = 커밋 전 필수 → 커밋마다 이 검사를 통과).
 *
 * 검사 항목 (draft = posts.status !== 'published', projects.draft === true):
 *   1. out/ 전체 텍스트 산출물에 draft의 title/summary가 등장하지 않는다
 *   2. draft 페이지의 <title>은 404 폴백이다
 *   3. sitemap.xml / feed.xml에 draft 슬러그가 없다
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const OUT = 'out'
const TEXT_EXT = /\.(html|txt|xml|json|js|rss)$/

if (!existsSync(OUT) || !existsSync('.velite/posts.json')) {
  console.error('[draft-leak] out/ 또는 .velite/ 가 없습니다 — npm run build 이후에 실행하세요')
  process.exit(1)
}

const posts = JSON.parse(readFileSync('.velite/posts.json', 'utf8'))
const projects = JSON.parse(readFileSync('.velite/projects.json', 'utf8'))

const drafts = [
  ...posts.filter((p) => p.status !== 'published'),
  ...projects.filter((p) => p.draft === true),
].map((p) => ({ title: p.title, summary: p.summary ?? p.description ?? '', slug: p.slug, permalink: p.permalink }))

if (drafts.length === 0) {
  console.log('[draft-leak] draft 콘텐츠 없음 — 검사 스킵')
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

  // 2. draft 페이지는 404 폴백 타이틀이어야 한다
  const page = [`${OUT}${d.permalink}.html`, `${OUT}${d.permalink}/index.html`].find(existsSync)
  if (!page) {
    leaks.push(`[${d.slug}] 페이지 산출물 없음 (${OUT}${d.permalink}.html) — 라우트 생성 확인 필요`)
  } else {
    const title = readFileSync(page, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
    if (!title.includes('404')) leaks.push(`[${d.slug}] <title>이 404 폴백이 아님: "${title}" (${page})`)
  }

  // 3. sitemap/feed에 슬러그가 없어야 한다
  for (const xml of ['sitemap.xml', 'feed.xml']) {
    const p = join(OUT, xml)
    if (existsSync(p) && readFileSync(p, 'utf8').includes(d.slug)) leaks.push(`[${d.slug}] 슬러그 노출: ${p}`)
  }
}

if (leaks.length > 0) {
  console.error(`[draft-leak] FAIL — ${leaks.length}건 누출:`)
  for (const l of [...new Set(leaks)]) console.error(`  - ${l}`)
  process.exit(1)
}

console.log(`[draft-leak] OK — draft ${drafts.length}건, 산출물 ${files.length}개 파일 검사 통과`)
