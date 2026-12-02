// CORPUS KV 업로드 계획: 무엇을 올리고 무엇을 지울지 정한다.
// KV 를 건드리지 않는 순수 함수라서 테스트가 실제 KV 없이 공개 경계를 검사할 수 있다.
//
// 공개 경계는 status: published 하나다(ADR-045 결정 2). preview 와 draft 는 올리지 않고,
// 이미 올라가 있으면 지운다. draft 로 내린 글이 면접관 자료에 남는 사고를 막는다(C9K-264).

const POST_PREFIX = "posts:";

/**
 * @param {Array<{slug: string, status: string, raw?: string}>} posts .velite/posts.json 의 내용
 * @param {string[]} existingKeys CORPUS KV 에 지금 있는 posts: 키
 * @returns {{put: Array<{key: string, body: string}>, del: string[]}}
 */
export function planCorpus(posts, existingKeys) {
  const published = posts.filter((p) => p.status === "published");
  const put = published.map((p) => ({ key: `${POST_PREFIX}${p.slug}`, body: p.raw ?? "" }));
  const keep = new Set(put.map((p) => p.key));
  const del = existingKeys.filter((k) => k.startsWith(POST_PREFIX) && !keep.has(k));
  return { put, del };
}
