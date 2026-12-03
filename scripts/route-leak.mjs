/**
 * draft 주소 누출 판정 (C9K-437)
 *
 * 정적 export는 generateStaticParams의 slug마다 `<slug>.html`, `<slug>.txt`, `<slug>/` 아래의
 * RSC 조각을 만든다. draft 글을 notFound()로만 막으면 화면은 404 안내여도 파일이 있어 Worker가
 * 상태 코드 200으로 내보내고, 파일 이름만으로 draft slug가 확인된다. 그래서 내용이 아니라
 * 경로를 본다: draft의 주소 아래로 파일이 하나라도 있으면 누출이다.
 *
 * 순수 함수라 파일 시스템을 읽지 않는다. 호출부(check-draft-leak.mjs)가 out/ 상대 경로 목록을 넘긴다.
 */

/** 같은 라우트 접두사: `blog/foo`는 `blog/foo.html`, `blog/foo.txt`, `blog/foo/...`에 걸리고 `blog/foobar`에는 걸리지 않는다 */
function underRoute(path, route) {
  if (!path.startsWith(route)) return false
  const next = path.charAt(route.length)
  return next === '' || next === '.' || next === '/'
}

/** 자리표시 slug가 나갈 수 있는 동적 라우트의 부모 경로 */
export const PLACEHOLDER_PARENTS = ['blog', 'blog/tag', 'projects']

/**
 * @param {string[]} paths out/ 기준 상대 경로(POSIX, 디렉터리 포함)
 * @param {{ slug: string, permalink: string }[]} drafts draft 글, draft 프로젝트
 * @param {string[]} hiddenTags 발행된 글에는 없고 draft(또는 preview)에만 달린 태그
 * @param {string} placeholder content.ts의 EMPTY_ROUTE_PLACEHOLDER
 * @returns {string[]} 누출 설명 목록
 */
export function findRouteLeaks(paths, drafts, hiddenTags, placeholder) {
  const leaks = []

  for (const d of drafts) {
    const route = d.permalink.replace(/^\//, '')
    for (const p of paths) {
      if (underRoute(p, route)) leaks.push(`[${d.slug}] draft 주소의 산출물 존재: out/${p}`)
    }
  }

  for (const tag of hiddenTags) {
    for (const route of new Set([`blog/tag/${tag}`, `blog/tag/${encodeURIComponent(tag)}`])) {
      for (const p of paths) {
        if (underRoute(p, route)) leaks.push(`[tag:${tag}] draft에만 달린 태그의 산출물 존재: out/${p}`)
      }
    }
  }

  // 자리표시는 빌드를 통과시키려고만 넣은 것이다. 남으면 200 페이지가 하나 생긴다
  for (const parent of PLACEHOLDER_PARENTS) {
    for (const p of paths) {
      if (underRoute(p, `${parent}/${placeholder}`)) leaks.push(`자리표시 산출물이 남음: out/${p}`)
    }
  }

  return leaks
}
