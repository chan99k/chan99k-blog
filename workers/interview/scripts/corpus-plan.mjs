// CORPUS KV 업로드 계획: 무엇을 올리고 무엇을 지울지 정한다.
// KV 를 건드리지 않는 순수 함수라서 테스트가 실제 KV 없이 공개 경계를 검사할 수 있다.
//
// 공개 경계는 status: published 하나다(ADR-045 결정 2). 프로젝트는 draft: true 가 아닌 것이다.
// preview 와 draft 는 올리지 않고, 이미 올라가 있으면 지운다. draft 로 내린 글이 자료에 남는 사고를 막는다(C9K-264).
//
// 키는 두 갈래다.
// - posts:<slug>       면접관(owner 면접)이 읽는 글 본문. 면접이 public: 으로 옮기면 걷는다(후속)
// - public:...         채팅이 읽는 공개 자료(조각 5, C9K-432). 모양의 SSOT 는 워커의 src/domain/chat/PublicCorpus.ts 이고,
//   무엇을 담을지는 빌드가 정한다(velite prepare 가 buildPublicCorpus 로 .velite/public-corpus.json 을 쓴다).
//   여기서는 그 키를 쓰고 남은 키를 지우기만 한다. 묶음 상한도 빌드에서 걸린다

const POST_PREFIX = 'posts:'
export const PUBLIC_PREFIX = 'public:'
export const BUNDLE_KEY = 'public:bundle'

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

/**
 * 채팅 공개 자료의 업로드 계획. 무엇을 담을지는 빌드가 이미 정했다(.velite/public-corpus.json, 워커 도메인의
 * buildPublicCorpus). 여기서는 그 키를 모두 쓰고, KV 의 public: 키 가운데 목록에 없는 것을 지우기만 한다.
 * @param {{tokens: number, entries: Array<{key: string, value: unknown}>}} corpus .velite/public-corpus.json 의 내용
 * @param {string[]} existingKeys CORPUS KV 에 지금 있는 public: 키
 * @returns {{put: Array<{key: string, body: string}>, del: string[]}}
 */
export function planPublicUpload(corpus, existingKeys) {
  if (!corpus || !Array.isArray(corpus.entries) || corpus.entries.length === 0) {
    throw new Error('.velite/public-corpus.json 이 비었거나 모양이 아닙니다. npm run build 를 다시 하세요.')
  }
  const put = corpus.entries.map((e) => {
    if (typeof e?.key !== 'string' || !e.key.startsWith(PUBLIC_PREFIX)) {
      throw new Error(`공개 자료의 키가 ${PUBLIC_PREFIX} 로 시작하지 않습니다: ${e?.key}`)
    }
    return { key: e.key, body: JSON.stringify(e.value) }
  })
  if (!put.some((p) => p.key === BUNDLE_KEY)) throw new Error(`공개 자료에 ${BUNDLE_KEY} 가 없습니다.`)
  const keep = new Set(put.map((p) => p.key))
  const del = existingKeys.filter((k) => k.startsWith(PUBLIC_PREFIX) && !keep.has(k))
  return { put, del }
}
