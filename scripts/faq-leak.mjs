/**
 * draft FAQ 의 글자가 빌드 산출물에 있는지 찾는다. check-draft-leak.mjs 가 부르고 테스트가 직접 부른다.
 *
 * 답은 문단 전체가 아니라 글자 조각 단위로 찾는다. 산출물(`/faq.json`)에서는 한 문단이 번호 칩을 경계로
 * `{"t":"text","v":"…"},{"t":"cite","n":1},{"t":"text","v":"."}` 처럼 쪼개져 실려서, 문단 전체를 찾으면 칩이
 * 낀 문단을 놓친다(2026-12-02 리뷰). 8자 미만의 조각은 우연히 겹치기 쉬워서 찾지 않는다.
 */

const MIN_PIECE = 8

const escapeHtml = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
const escapeJson = (s) => JSON.stringify(s).slice(1, -1)

/** 산출물에 실릴 수 있는 모양들: 원문, HTML 이스케이프, JSON 이스케이프, HTML 안에 든 JSON */
export function needleVariants(text) {
  return [...new Set([text, escapeHtml(text), escapeJson(text), escapeJson(escapeHtml(text))])].filter((n) => n.length > 0)
}

/** 질문과 답의 글자 조각(번호 칩은 제외) */
export function faqPieces(faq) {
  const parts = (faq.blocks ?? []).flatMap((block) => block.filter((x) => x.t === 'text').map((x) => x.v))
  return [faq.question, ...parts].filter((t) => typeof t === 'string' && t.length >= MIN_PIECE)
}

/**
 * @param {Array<{slug: string, status: string, question: string, blocks?: Array<Array<{t: string, v?: string}>>}>} faqs
 * @param {Array<{path: string, body: string}>} files 산출물의 텍스트 파일
 * @returns {string[]} 누출 설명
 */
export function findFaqLeaks(faqs, files) {
  const published = new Set(faqs.filter((f) => f.status === 'published').flatMap(faqPieces))
  const leaks = []
  for (const faq of faqs.filter((f) => f.status !== 'published')) {
    for (const piece of faqPieces(faq)) {
      if (published.has(piece)) continue
      for (const needle of needleVariants(piece)) {
        for (const file of files) {
          if (file.body.includes(needle)) leaks.push(`[faq:${faq.slug}] draft FAQ 글자 노출 "${piece.slice(0, 20)}": ${file.path}`)
        }
      }
    }
  }
  return [...new Set(leaks)]
}
