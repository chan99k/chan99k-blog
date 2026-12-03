/**
 * draft 표현(content/expressions/)의 글자가 빌드 산출물에 있는지 찾는다. check-draft-leak.mjs 가 부르고
 * 테스트가 직접 부른다. 찾는 방식과 한계는 faq-leak.mjs 와 같다(조각 단위, 12자 이상, 여러 이스케이프 모양).
 *
 * 지금은 어떤 화면도 표현을 그리지 않으므로 이 검사는 늘 통과해야 한다. 표현을 쓰는 화면(조각 5)이
 * draft 를 걸러 내지 못하는 순간을 잡으려고 미리 둔다.
 *
 * 조각은 문장 단위다. 승인한 문단은 보통 줄 하나(최대 600자)라서 줄 전체를 찾으면 앞 몇 문장만 실린
 * 누출을 놓친다(2026-12-03 리뷰). 줄을 문장 끝(. ! ? 와 그 뒤의 공백)에서 나누고, 문장 끝이 없이 긴 줄은
 * PIECE_CHARS 글자씩 자른다. 줄 전체도 조각에 넣는다. 12자 미만의 문장으로만 된 줄은 문장 조각이 하나도
 * 남지 않아 검사에서 통째로 빠졌다(C9K-439).
 * 발행된 표현이나 발행된 문서(글, 프로젝트, FAQ)에 이미 있는 조각은 누출로 세지 않는다.
 * 여전히 문장의 일부만 실리거나 다른 말로 바뀌어 실린 경우는 검사 밖이다.
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 문장 끝이 없는 긴 글을 이 길이씩 자른다 */
export const PIECE_CHARS = 40

/** 본문을 문장으로, 긴 문장은 PIECE_CHARS 씩 나눈 조각 가운데 MIN_PIECE 이상인 것 */
export function expressionPieces(expression) {
  const lines = (expression.raw ?? '').split('\n').map((line) => line.trim())
  const sentences = lines.flatMap((line) => line.split(/(?<=[.!?])\s+/)).map((piece) => piece.trim())
  const pieces = sentences.flatMap((sentence) => {
    const chars = [...sentence]
    if (chars.length <= PIECE_CHARS) return [sentence]
    const out = []
    for (let i = 0; i < chars.length; i += PIECE_CHARS) out.push(chars.slice(i, i + PIECE_CHARS).join('').trim())
    return out
  })
  return [...new Set([...lines, ...pieces])].filter((piece) => piece.length >= MIN_PIECE)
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
