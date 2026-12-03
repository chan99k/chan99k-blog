/**
 * draft FAQ 의 글자가 빌드 산출물에 있는지 찾는다. check-draft-leak.mjs 가 부르고 테스트가 직접 부른다.
 *
 * 알려진 한계(2026-12-02 리뷰):
 * - 조각 전체가 그대로 실린 경우만 찾는다. 문장의 일부만 실리거나 다른 말로 바뀌어 실린 경우는 검사 밖이다.
 * - 답은 문단 전체가 아니라 글자 조각 단위로 찾는다. 산출물(`/faq.json`)에서는 한 문단이 번호 칩을 경계로
 *   `{"t":"text","v":"…"},{"t":"cite","n":1},{"t":"text","v":"."}` 처럼 쪼개져 실려서, 문단 전체를 찾으면 칩이 낀
 *   문단을 놓친다.
 * - MIN_PIECE(12자) 미만의 조각은 찾지 않는다. 짧은 조각은 우연히 겹치기 쉬워 발행된 글과 8자만 겹쳐도
 *   빌드(배포)가 멈췄다. 올릴수록 오탐은 줄고 검사 밖이 늘어난다. 칩이 낀 문단에서 칩 앞뒤의 짧은 조각은
 *   검사 밖이 되지만, 보통 긴 조각이 같은 문단에 있어 함께 잡힌다.
 * - 발행된 문서(글, 프로젝트 소개)의 글자와 preview 글의 제목, 요약에 이미 있는 조각은 누출이 아니다
 *   (publishedTexts). draft FAQ 에만 있는 글자를 찾는다. 그 글자가 우연히 공개된 글자에도 있으면 산출물에
 *   있어도 구별할 수 없다.
 */

export const MIN_PIECE = 12

const escapeHtml = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
const escapeJson = (s) => JSON.stringify(s).slice(1, -1)

/**
 * 산출물에 실릴 수 있는 모양들: 원문, HTML 이스케이프, JSON 이스케이프(`/faq.json`), JSON 안의 HTML 이스케이프,
 * JSON 이 두 번 이스케이프된 것(HTML 안의 RSC 페이로드 `self.__next_f.push([1,"…"])`)
 */
export function needleVariants(text) {
  const html = escapeHtml(text)
  return [
    ...new Set([text, html, escapeJson(text), escapeJson(html), escapeJson(escapeJson(text)), escapeJson(escapeJson(html))]),
  ].filter((n) => n.length > 0)
}

/** 질문과 답의 글자 조각(번호 칩은 제외) */
export function faqPieces(faq) {
  const parts = (faq.blocks ?? []).flatMap((block) => block.filter((x) => x.t === 'text').map((x) => x.v))
  return [faq.question, ...parts].filter((t) => typeof t === 'string' && t.length >= MIN_PIECE)
}

/**
 * 공개된 문서가 화면에 싣는 글자. `.velite` 의 레코드에서 얻는다(산출물에서 거꾸로 추리지 않는다).
 * 글은 status 가 published, 프로젝트는 draft 가 아닌 것을 모은다.
 * preview 글은 상세 페이지가 제목과 요약만 보여 주므로(blog/[slug]/page.tsx 의 PreviewNotice) 그 둘만 더한다.
 * 본문(paragraphs)은 공개가 아니라서 더하지 않는다. 더하면 본문을 옮겨 쓴 draft FAQ 의 누출을 놓친다.
 */
export function publishedTexts(posts, projects) {
  const pick = (doc) => [
    doc.title,
    doc.summary,
    doc.role,
    ...(doc.highlights ?? []),
    ...(doc.techStack ?? []),
    ...(doc.paragraphs ?? []).map((p) => p.text),
  ]
  return [
    ...posts.filter((p) => p.status === 'published').flatMap(pick),
    ...posts.filter((p) => p.status === 'preview').flatMap((p) => [p.title, p.summary]),
    ...projects.filter((p) => p.draft !== true).flatMap(pick),
  ].filter((t) => typeof t === 'string' && t.length > 0)
}

/**
 * @param {Array<{slug: string, status: string, question: string, blocks?: Array<Array<{t: string, v?: string}>>}>} faqs
 * @param {Array<{path: string, body: string}>} files 산출물의 텍스트 파일
 * @param {string[]} [docTexts] 발행된 문서의 글자(publishedTexts). 여기 이미 있는 조각은 누출로 세지 않는다
 * @returns {string[]} 누출 설명. 어느 FAQ 의 어느 조각이 어느 파일에서 나왔는지 적는다
 */
export function findFaqLeaks(faqs, files, docTexts = []) {
  const published = new Set(faqs.filter((f) => f.status === 'published').flatMap(faqPieces))
  const knownPublic = (piece) => published.has(piece) || docTexts.some((t) => t.includes(piece))
  const leaks = []
  for (const faq of faqs.filter((f) => f.status !== 'published')) {
    for (const piece of faqPieces(faq)) {
      if (knownPublic(piece)) continue
      for (const needle of needleVariants(piece)) {
        for (const file of files) {
          if (file.body.includes(needle)) {
            const shown = piece.length > 40 ? `${piece.slice(0, 40)}…` : piece
            leaks.push(`[faq:${faq.slug}] draft FAQ 글자 노출 조각 "${shown}": ${file.path}`)
          }
        }
      }
    }
  }
  return [...new Set(leaks)]
}
