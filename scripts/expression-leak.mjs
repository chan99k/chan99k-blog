/**
 * draft 표현(content/expressions/)의 글자가 빌드 산출물에 있는지 찾는다. check-draft-leak.mjs 가 부르고
 * 테스트가 직접 부른다. 찾는 방식과 한계는 faq-leak.mjs 와 같다(조각 단위, 12자 이상, 여러 이스케이프 모양).
 *
 * 지금은 어떤 화면도 표현을 그리지 않으므로 이 검사는 늘 통과해야 한다. 표현을 쓰는 화면(조각 5)이
 * draft 를 걸러 내지 못하는 순간을 잡으려고 미리 둔다.
 *
 * 조각은 본문의 줄 단위다. 승인한 문단은 마크다운 서식이 없는 글이라 줄이 곧 산출물에 실릴 글자다.
 * 발행된 표현이나 발행된 문서(글, 프로젝트, FAQ)에 이미 있는 줄은 누출로 세지 않는다.
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 본문의 줄 가운데 MIN_PIECE 이상인 것 */
export function expressionPieces(expression) {
  return (expression.raw ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length >= MIN_PIECE)
}

/**
 * @param {Array<{slug: string, status: string, raw?: string}>} expressions .velite/expressions.json
 * @param {Array<{path: string, body: string}>} files 산출물의 텍스트 파일
 * @param {string[]} [docTexts] 발행된 문서의 글자. 여기 이미 있는 조각은 누출로 세지 않는다
 * @returns {string[]} 누출 설명. 어느 표현의 어느 조각이 어느 파일에서 나왔는지 적는다
 */
export function findExpressionLeaks(expressions, files, docTexts = []) {
  const published = new Set(expressions.filter((e) => e.status === 'published').flatMap(expressionPieces))
  const knownPublic = (piece) => published.has(piece) || docTexts.some((t) => t.includes(piece))
  const leaks = []
  for (const expression of expressions.filter((e) => e.status !== 'published')) {
    for (const piece of expressionPieces(expression)) {
      if (knownPublic(piece)) continue
      for (const needle of needleVariants(piece)) {
        for (const file of files) {
          if (file.body.includes(needle)) {
            const shown = piece.length > 40 ? `${piece.slice(0, 40)}…` : piece
            leaks.push(`[expression:${expression.slug}] draft 표현 글자 노출 조각 "${shown}": ${file.path}`)
          }
        }
      }
    }
  }
  return [...new Set(leaks)]
}
