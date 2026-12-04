// CORPUS KV 업로드 계획: 무엇을 올리고 무엇을 지울지 정한다.
// KV 를 건드리지 않는 순수 함수라서 테스트가 실제 KV 없이 공개 경계를 검사할 수 있다.
//
// 공개 경계는 status: published 하나다(ADR-045 결정 2). 프로젝트는 draft: true 가 아닌 것이다.
// preview 와 draft 는 올리지 않고, 이미 올라가 있으면 지운다. draft 로 내린 글이 자료에 남는 사고를 막는다(C9K-264).
//
// 키는 두 갈래다.
// - posts:<slug>       면접관(owner 면접)이 읽는 글 본문. 면접이 public: 으로 옮기면 걷는다(후속)
// - public:...         채팅이 읽는 공개 자료(조각 5, C9K-432). 모양의 SSOT 는 워커의 src/domain/chat/PublicCorpus.ts
//   public:bundle                항상 붙는 묶음(소개, FAQ, 승인 표현, 글과 프로젝트의 제목과 요약)
//   public:doc:post:<slug>       글 한 편의 섹션과 문단
//   public:doc:project:<slug>    프로젝트 소개 한 편의 섹션과 문단

const POST_PREFIX = 'posts:'
export const PUBLIC_PREFIX = 'public:'
export const BUNDLE_KEY = 'public:bundle'
const PUBLIC_CORPUS_VERSION = 1

// 워커 src/domain/chat/ChatLimits.ts 의 BUNDLE_TOKEN_LIMIT, Estimates.ts 의 CHARS_PER_TOKEN 사본이다. SSOT 는 그쪽이다.
export const BUNDLE_TOKEN_LIMIT = 20000
const CHARS_PER_TOKEN = 1
// 항목 하나마다 프롬프트에서 붙는 꾸밈(별칭, 줄바꿈, 구분자)의 어림
const ITEM_OVERHEAD_CHARS = 12

/**
 * 면접관이 읽는 글 본문 계획.
 * @param {Array<{slug: string, status: string, raw?: string}>} posts .velite/posts.json 의 내용
 * @param {string[]} existingKeys CORPUS KV 에 지금 있는 posts: 키
 * @returns {{put: Array<{key: string, body: string}>, del: string[]}}
 */
export function planCorpus(posts, existingKeys) {
  const put = posts
    .filter((p) => p.status === 'published')
    .map((p) => ({ key: `${POST_PREFIX}${p.slug}`, body: p.raw ?? '' }))
  const keep = new Set(put.map((p) => p.key))
  const del = existingKeys.filter((k) => k.startsWith(POST_PREFIX) && !keep.has(k))
  return { put, del }
}

const docOf = (kind, d) => ({
  v: PUBLIC_CORPUS_VERSION,
  kind,
  slug: d.slug,
  title: d.title,
  permalink: d.permalink,
  sections: (d.sections ?? []).map((s) => ({ id: s.id, title: s.title })),
  paragraphs: (d.paragraphs ?? []).map((p) => ({ id: p.id, section: p.section, text: p.text })),
})

/**
 * 묶음의 크기(토큰 어림). 모델에 들어가는 글자만 센다. 워커의 renderBundle 과 같은 항목을 센다.
 * @param {object} bundle
 */
export function measureBundle(bundle) {
  const strings = [
    ...bundle.about.map((a) => a.text),
    ...bundle.faqs.flatMap((f) => [f.question, f.answerText]),
    ...bundle.expressions.map((e) => e.text),
    ...bundle.docs.flatMap((d) => [d.kind, d.slug, d.title, d.summary]),
  ]
  const items = bundle.about.length + bundle.faqs.length + bundle.expressions.length + bundle.docs.length
  const chars = strings.reduce((n, s) => n + [...(s ?? '')].length, 0) + items * ITEM_OVERHEAD_CHARS
  return Math.ceil(chars / CHARS_PER_TOKEN)
}

/**
 * 채팅이 읽는 공개 자료 계획. 발행된 것만 담는다. 묶음이 BUNDLE_TOKEN_LIMIT 를 넘으면 던진다(업로드를 멈춘다).
 *
 * @param {{
 *   posts: Array<{slug: string, status: string, title: string, summary: string, permalink: string, project?: string, sections?: any[], paragraphs?: any[]}>,
 *   projects?: Array<{slug: string, draft?: boolean, title: string, summary: string, permalink: string, sections?: any[], paragraphs?: any[]}>,
 *   faqs?: Array<{slug: string, status: string, question: string, answerText?: string, chip?: boolean, order?: number}>,
 *   expressions?: Array<{slug: string, status: string, raw?: string, approvedAt: string}>,
 *   about?: Array<{id: string, text: string}>,
 * }} input .velite 의 내용. about 은 소개 문단(소유자가 쓰는 중이라 지금은 비어 있다)
 * @param {string[]} existingKeys CORPUS KV 에 지금 있는 public: 키
 * @returns {{put: Array<{key: string, body: string}>, del: string[], tokens: number}}
 */
export function planPublicCorpus(input, existingKeys) {
  const posts = input.posts.filter((p) => p.status === 'published')
  const projects = (input.projects ?? []).filter((p) => p.draft !== true)
  const faqs = (input.faqs ?? []).filter((f) => f.status === 'published')
  const expressions = (input.expressions ?? []).filter((e) => e.status === 'published')
  const publishedProjects = new Set(projects.map((p) => p.slug))

  const listed = (kind, d) => ({
    kind,
    slug: d.slug,
    title: d.title,
    summary: d.summary ?? '',
    permalink: d.permalink,
    // 발행되지 않은 프로젝트를 가리키면 카드가 draft 프로젝트를 보이게 된다. 빼 둔다
    ...(kind === 'post' && d.project && publishedProjects.has(d.project) ? { project: d.project } : {}),
    // 섹션 목록은 넣지 않는다(문서 키에 있다). 글 57편의 섹션 제목만으로 상한을 넘는다(2026-12-03 측정)
  })

  const bundle = {
    v: PUBLIC_CORPUS_VERSION,
    tokens: 0,
    docs: [...projects.map((p) => listed('project', p)), ...posts.map((p) => listed('post', p))],
    faqs: faqs.map((f) => ({
      slug: f.slug,
      question: f.question,
      answerText: f.answerText ?? '',
      chip: f.chip === true,
      order: f.order ?? 100,
    })),
    expressions: expressions.map((e) => ({ slug: e.slug, text: (e.raw ?? '').trim(), approvedAt: e.approvedAt })),
    about: (input.about ?? []).map((a) => ({ id: a.id, text: a.text })),
  }
  bundle.tokens = measureBundle(bundle)
  if (bundle.tokens > BUNDLE_TOKEN_LIMIT) {
    throw new Error(
      `항상 붙는 묶음이 약 ${bundle.tokens}토큰으로 상한 ${BUNDLE_TOKEN_LIMIT}토큰을 넘습니다. FAQ 나 승인 표현을 줄이거나 상한을 다시 정하세요.`,
    )
  }

  const put = [
    { key: BUNDLE_KEY, body: JSON.stringify(bundle) },
    ...projects.map((p) => ({ key: `${PUBLIC_PREFIX}doc:project:${p.slug}`, body: JSON.stringify(docOf('project', p)) })),
    ...posts.map((p) => ({ key: `${PUBLIC_PREFIX}doc:post:${p.slug}`, body: JSON.stringify(docOf('post', p)) })),
  ]
  const keep = new Set(put.map((p) => p.key))
  const del = existingKeys.filter((k) => k.startsWith(PUBLIC_PREFIX) && !keep.has(k))
  return { put, del, tokens: bundle.tokens }
}
