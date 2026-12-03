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
 *
 * 공백은 정규화해 비교한다. 조각, 산출물, 발행된 문서 모두 연속된 공백(줄바꿈, 탭 포함)을 한 칸으로
 * 바꾼다. 마크다운이 줄을 바꿔 그리거나 HTML 이 줄을 감싸도 잡는다.
 *
 * 남은 한계(미탐):
 * - 문장의 일부만 실리거나 다른 말로 바뀌어 실린 경우. 12자 미만의 조각만 실린 경우
 * - 공백이 아닌 것으로 바뀐 공백. HTML 의 &nbsp;, JSON 안의 이스케이프된 줄바꿈("\n" 두 글자),
 *   태그 사이에 끼어 갈린 글자(<p>장애가 <b>나면</b>)는 정규화되지 않는다
 * - 문장 끝 뒤에 공백 없이 이어진 문장(".다음")은 한 문장으로 본다
 * 남은 한계(오탐):
 * - 같은 글자가 우연히 다른 공개 문서에 있는데 docTexts 로 넘어오지 않은 경우(예: 코드 블록, 생성된 목록)
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 연속된 공백(줄바꿈, 탭 포함)을 한 칸으로 바꾸고 앞뒤를 자른다 */
export function normalizeSpace(text) {
  return text.replace(/\s+/g, ' ').trim()
}

/** 문장 끝이 없는 긴 글을 이 길이씩 자른다 */
export const PIECE_CHARS = 40

/** 본문을 문장으로, 긴 문장은 PIECE_CHARS 씩 나눈 조각 가운데 MIN_PIECE 이상인 것 */
export function expressionPieces(expression) {
  const lines = (expression.raw ?? '').split('\n').map(normalizeSpace)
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
  const docs = docTexts.map(normalizeSpace)
  const knownPublic = (piece) => published.has(piece) || docs.some((t) => t.includes(piece))
  // 산출물도 공백을 정규화한 글자와 비교한다. 파일마다 한 번만 만든다
  const bodies = files.map((f) => ({ path: f.path, body: normalizeSpace(f.body) }))
  const leaks = []
  for (const expression of expressions.filter((e) => e.status !== 'published')) {
    for (const piece of expressionPieces(expression)) {
      if (knownPublic(piece)) continue
      for (const needle of needleVariants(piece)) {
        for (const file of bodies) {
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
