// CORPUS KV 업로드 계획: 무엇을 올리고 무엇을 지울지 정한다.
// KV 를 건드리지 않는 순수 함수라서 테스트가 실제 KV 없이 공개 경계를 검사할 수 있다.
//
// 공개 경계는 status: published 하나다(ADR-045 결정 2). preview 와 draft 는 올리지 않고,
// 이미 올라가 있으면 지운다. draft 로 내린 글이 면접관 자료에 남는 사고를 막는다(C9K-264).

const POST_PREFIX = "posts:";
const FAQ_PREFIX = "faq:";
const EXPRESSION_PREFIX = "expr:";

/**
 * @param {Array<{slug: string, status: string, raw?: string}>} posts .velite/posts.json 의 내용
 * @param {string[]} existingKeys CORPUS KV 에 지금 있는 posts: 와 faq: 키
 * @param {Array<{slug: string, status: string, question: string, answerText?: string}>} [faqs] .velite/faq.json 의 내용
 * @returns {{put: Array<{key: string, body: string}>, del: string[]}}
 *
 * FAQ 는 질문과 답(번호 칩 없는 글자)을 한 본문으로 계획한다. 아직 upload-corpus.mjs 가 FAQ 를 넘기지 않아
 * 실제로 올라가지는 않는다. 키 접두사 `faq:` 는 임시이고, 자료를 `public:` 접두사로 가르며 업로드를 켜는 일은
 * 모델이 자료를 읽기 시작하는 조각에서 한다(C9K-399 결정 7). 그때까지 이 함수는 "draft FAQ 는 목록에 없다"를
 * 테스트로 지키는 자리다.
 *
 * 승인된 표현(content/expressions/, C9K-430)도 같다. 네 번째 인자로 받고 published 만 계획하며 본문은 승인한
 * 문단뿐이다(원래 답변과 질문은 파일에도 없다). 업로드는 FAQ 와 함께 조각 5 가 켠다. 접두사 `expr:` 도 임시다.
 *
 * @param {Array<{slug: string, status: string, raw?: string}>} [expressions] .velite/expressions.json 의 내용
 */
export function planCorpus(posts, existingKeys, faqs = [], expressions = []) {
  const publishedPosts = posts.filter((p) => p.status === "published");
  const publishedFaqs = faqs.filter((f) => f.status === "published");
  const publishedExpressions = expressions.filter((e) => e.status === "published");
  const put = [
    ...publishedPosts.map((p) => ({ key: `${POST_PREFIX}${p.slug}`, body: p.raw ?? "" })),
    ...publishedFaqs.map((f) => ({ key: `${FAQ_PREFIX}${f.slug}`, body: `${f.question}\n\n${f.answerText ?? ""}` })),
    ...publishedExpressions.map((e) => ({ key: `${EXPRESSION_PREFIX}${e.slug}`, body: (e.raw ?? "").trim() })),
  ];
  const keep = new Set(put.map((p) => p.key));
  const managed = (k) => k.startsWith(POST_PREFIX) || k.startsWith(FAQ_PREFIX) || k.startsWith(EXPRESSION_PREFIX);
  const del = existingKeys.filter((k) => managed(k) && !keep.has(k));
  return { put, del };
}
