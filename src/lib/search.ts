/**
 * 사이트 검색 인덱스 빌더 & 검색 함수 (순수 함수, 사이드이펙트 없음)
 *
 * - buildSearchIndex: velite posts/projects로부터 검색용 문서 배열을 만든다.
 *   draft는 includeDrafts가 true일 때만 포함한다 — 프로덕션 빌드에서 draft가
 *   search-index.json에 실리면 scripts/check-draft-leak.mjs가 title/summary
 *   노출로 잡는다. 이 파라미터가 테스트 가능한 명시적 가드다.
 * - search: 토큰 단위 AND 매칭 + 대소문자 무시 부분 문자열 매칭으로 점수를 매겨
 *   정렬된 결과를 돌려준다. 형태소 분석은 하지 않는다(한국어 조사 변형은 못 잡음).
 */
import type { Post, Project } from '../../.velite'

// ─────────────────────────────────────────────────────────────
// 타입
// ─────────────────────────────────────────────────────────────

export type SearchDocKind = 'post' | 'project'

export interface SearchDoc {
  kind: SearchDocKind
  slug: string
  url: string
  title: string
  summary: string
  category: string | null
  tags: string[]
  project: string | null
  date: string
  isDraft: boolean
  /** 코드블록·마크다운 문법을 걷어내고 공백을 접은 본문. 최대 길이로 잘린다 */
  text: string
}

export interface SearchHit {
  doc: SearchDoc
  score: number
  /** 제목에서 강조할 [start, end) 구간 (문자 인덱스). 없으면 빈 배열 */
  titleRanges: Array<[number, number]>
  /** 본문/요약에서 뽑은 짧은 발췌 */
  snippet: string
  /** snippet 문자열 안에서 강조할 [start, end) 구간 */
  snippetRanges: Array<[number, number]>
}

const MAX_TEXT_LENGTH = 4000
const SNIPPET_RADIUS = 60
const SNIPPET_MAX_LENGTH = 160

// ─────────────────────────────────────────────────────────────
// 본문 정제
// ─────────────────────────────────────────────────────────────

/**
 * 마크다운/MDX 원문에서 코드펜스·인라인코드·마크업을 걷어내고
 * 공백을 접어 평문 텍스트로 만든다. 완벽한 파서가 아니라 검색용 근사치다.
 */
export function stripMarkdown(raw: string): string {
  let text = raw
    // 코드펜스(```...```) 통째로 제거
    .replace(/```[\s\S]*?```/g, ' ')
    // 인라인 코드
    .replace(/`[^`]*`/g, ' ')
    // 이미지 ![alt](url) → alt만 남김
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    // 링크 [text](url) → text만 남김
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // JSX/HTML 태그
    .replace(/<[^>]+>/g, ' ')
    // frontmatter 구분선 (혹시 raw에 남아있는 경우)
    .replace(/^---$/gm, ' ')
    // 헤딩/강조/인용 마크업 기호
    .replace(/[#>*_~]/g, ' ')
    // 공백 접기
    .replace(/\s+/g, ' ')
    .trim()

  if (text.length > MAX_TEXT_LENGTH) {
    text = text.slice(0, MAX_TEXT_LENGTH)
  }
  return text
}

// ─────────────────────────────────────────────────────────────
// 인덱스 빌드
// ─────────────────────────────────────────────────────────────

function isPostDraft(post: Post): boolean {
  return post.status !== 'published'
}

function isProjectDraft(project: Project): boolean {
  return project.draft === true
}

/**
 * posts/projects로부터 검색 인덱스를 만든다.
 *
 * @param includeDrafts - true면 draft도 포함한다. 프로덕션 빌드(검색 라우트)에서는
 *   반드시 false로 호출해야 한다 — true는 next dev 미리보기 전용이다.
 */
export function buildSearchIndex(
  posts: readonly Post[],
  projects: readonly Project[],
  includeDrafts: boolean,
): SearchDoc[] {
  const postDocs: SearchDoc[] = posts
    .filter((post) => includeDrafts || !isPostDraft(post))
    .map((post) => ({
      kind: 'post' as const,
      slug: post.slug,
      url: post.permalink,
      title: post.title,
      summary: post.summary,
      category: post.category ?? null,
      tags: [...post.tags],
      project: post.project ?? null,
      date: post.publishedAt,
      isDraft: isPostDraft(post),
      text: stripMarkdown(post.raw ?? ''),
    }))

  const projectDocs: SearchDoc[] = projects
    .filter((project) => includeDrafts || !isProjectDraft(project))
    .map((project) => ({
      kind: 'project' as const,
      slug: project.slug,
      url: project.permalink,
      title: project.title,
      summary: project.summary,
      category: null,
      tags: [...project.techStack],
      project: null,
      date: project.startDate,
      isDraft: isProjectDraft(project),
      // projects는 raw가 없다(velite.config.ts — code만 생성) — highlights를 본문 대체로 쓴다
      text: stripMarkdown(project.highlights.join(' ')),
    }))

  return [...postDocs, ...projectDocs]
}

// ─────────────────────────────────────────────────────────────
// 검색
// ─────────────────────────────────────────────────────────────

/** 토큰화: 공백 기준 분리, 빈 토큰 제거. 특수문자는 그대로 둔다(부분 문자열 매칭이라 안전) */
function tokenize(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0)
}

function toLower(value: string): string {
  return value.toLowerCase()
}

/** haystack에서 needle이 등장하는 모든 [start, end) 구간을 찾는다 (대소문자 무시) */
function findRanges(haystack: string, needle: string): Array<[number, number]> {
  if (needle.length === 0) return []
  const lowerHay = toLower(haystack)
  const lowerNeedle = toLower(needle)
  const ranges: Array<[number, number]> = []
  let from = 0
  while (from <= lowerHay.length) {
    const idx = lowerHay.indexOf(lowerNeedle, from)
    if (idx === -1) break
    ranges.push([idx, idx + needle.length])
    from = idx + needle.length
  }
  return ranges
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length === 0) return []
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = [sorted[0]]
  for (const [start, end] of sorted.slice(1)) {
    const last = merged[merged.length - 1]
    if (start <= last[1]) {
      last[1] = Math.max(last[1], end)
    } else {
      merged.push([start, end])
    }
  }
  return merged
}

/** 필드 하나에 모든 토큰이 (AND) 등장하는지, 그리고 매칭 구간을 함께 돌려준다 */
function matchField(field: string, tokens: string[]): { matched: boolean; ranges: Array<[number, number]> } {
  if (tokens.length === 0) return { matched: false, ranges: [] }
  const lowerField = toLower(field)
  let allMatched = true
  const ranges: Array<[number, number]> = []
  for (const token of tokens) {
    const lowerToken = toLower(token)
    if (!lowerField.includes(lowerToken)) {
      allMatched = false
      continue
    }
    ranges.push(...findRanges(field, token))
  }
  return { matched: allMatched, ranges: mergeRanges(ranges) }
}

const WEIGHT_TITLE = 10
const WEIGHT_TAGS = 5
const WEIGHT_SUMMARY = 3
const WEIGHT_BODY = 1

/** 매칭된 범위 주변으로 발췌문을 만들고, 발췌문 좌표계로 변환된 하이라이트 구간을 돌려준다 */
function buildSnippet(source: string, ranges: Array<[number, number]>): { snippet: string; ranges: Array<[number, number]> } {
  if (source.length === 0) return { snippet: '', ranges: [] }
  if (ranges.length === 0) {
    const snippet = source.slice(0, SNIPPET_MAX_LENGTH)
    return { snippet: snippet.length < source.length ? `${snippet}…` : snippet, ranges: [] }
  }

  const [firstStart, firstEnd] = ranges[0]
  const start = Math.max(0, firstStart - SNIPPET_RADIUS)
  const end = Math.min(source.length, Math.max(firstEnd + SNIPPET_RADIUS, start + SNIPPET_MAX_LENGTH))
  const rawSnippet = source.slice(start, end)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < source.length ? '…' : ''
  const snippet = `${prefix}${rawSnippet}${suffix}`
  const offset = prefix.length - start

  const snippetRanges = ranges
    .map(([s, e]) => [s + offset, e + offset] as [number, number])
    .filter(([s, e]) => s >= 0 && e <= snippet.length)

  return { snippet, ranges: snippetRanges }
}

/**
 * 인덱스에서 query를 검색해 점수 내림차순으로 최대 limit개의 결과를 돌려준다.
 *
 * - 빈 질의, 공백뿐인 질의 -> 빈 결과
 * - 매우 긴 질의도 안전하다 (토큰 수만큼 선형 스캔)
 * - 특수문자는 리터럴 부분 문자열로 취급한다 (정규식 아님)
 */
export function search(index: readonly SearchDoc[], query: string, limit: number): SearchHit[] {
  const tokens = tokenize(query)
  if (tokens.length === 0) return []

  const hits: SearchHit[] = []

  for (const doc of index) {
    const titleMatch = matchField(doc.title, tokens)
    const tagsMatch = matchField(doc.tags.join(' '), tokens)
    const summaryMatch = matchField(doc.summary, tokens)
    const bodyMatch = matchField(doc.text, tokens)

    const matchedAny = titleMatch.matched || tagsMatch.matched || summaryMatch.matched || bodyMatch.matched
    if (!matchedAny) continue

    // 전체 AND 매칭이 아니면(필드 하나로는 모든 토큰이 안 모였지만 필드들을 합치면
    // 모일 수 있는 경우) 점수를 낮게 주되 결과에는 포함한다 — 한국어 조사 변형 등으로
    // 토큰이 필드 경계에 걸쳐 흩어질 수 있어 완전 배제하면 너무 빡빡해진다.
    const allTokensCovered = tokens.every((token) => {
      const lowerToken = toLower(token)
      return (
        toLower(doc.title).includes(lowerToken) ||
        toLower(doc.tags.join(' ')).includes(lowerToken) ||
        toLower(doc.summary).includes(lowerToken) ||
        toLower(doc.text).includes(lowerToken)
      )
    })
    if (!allTokensCovered) continue

    let score = 0
    if (titleMatch.matched) score += WEIGHT_TITLE
    if (tagsMatch.matched) score += WEIGHT_TAGS
    if (summaryMatch.matched) score += WEIGHT_SUMMARY
    if (bodyMatch.matched) score += WEIGHT_BODY

    const snippetSource = summaryMatch.ranges.length > 0 ? doc.summary : doc.text
    const snippetRangesSource = summaryMatch.ranges.length > 0 ? summaryMatch.ranges : bodyMatch.ranges
    const { snippet, ranges: snippetRanges } = buildSnippet(snippetSource, snippetRangesSource)

    hits.push({
      doc,
      score,
      titleRanges: titleMatch.ranges,
      snippet,
      snippetRanges,
    })
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return new Date(b.doc.date).getTime() - new Date(a.doc.date).getTime()
  })

  return hits.slice(0, limit)
}
