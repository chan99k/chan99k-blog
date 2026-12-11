/**
 * 채팅이 근거로 쓰는 공개 자료의 모양(ADR-045 결정 2, C9K-432).
 *
 * CORPUS KV 의 `public:` 접두사 아래에 있다. 업로드(workers/interview/scripts/corpus-plan.mjs 의 planPublicCorpus)가
 * `status: published` 인 것만 이 모양으로 올린다. 모양을 바꾸면 PUBLIC_CORPUS_VERSION 을 올리고 업로드도 고친다.
 *
 * - `public:bundle`: 항상 붙는 묶음. 작은 자료(FAQ, 소개, 승인 표현)와 글 목록(제목, 요약)
 * - `public:doc:post:<slug>`, `public:doc:project:<slug>`: 문서 한 편의 섹션과 문단. 모델이 도구로 섹션을 가져간다
 */
export const PUBLIC_CORPUS_VERSION = 1;

export const PUBLIC_PREFIX = "public:";
export const BUNDLE_KEY = "public:bundle";

/** 자료 문서의 종류. 이 배열이 정본이다. 이름 풀이, 파서, 출처 종류(Citation.ts 의 SOURCE_KINDS)가 여기서 나온다 */
export const DOC_KINDS = ["post", "project"] as const;
export type DocKind = (typeof DOC_KINDS)[number];

export const isDocKind = (x: unknown): x is DocKind => (DOC_KINDS as readonly unknown[]).includes(x);

export interface DocRef {
  kind: DocKind;
  slug: string;
}

export const docKey = (ref: DocRef) => `${PUBLIC_PREFIX}doc:${ref.kind}:${ref.slug}`;
/** 모델에게 보여 주는 문서 이름. 도구 입력으로 그대로 돌아온다 */
export const docName = (ref: DocRef) => `${ref.kind}:${ref.slug}`;

const DOC_NAME = new RegExp(`^(${DOC_KINDS.join("|")}):([^\\s:]+)$`);

export function parseDocName(name: unknown): DocRef | null {
  if (typeof name !== "string") return null;
  const match = name.match(DOC_NAME);
  return match ? { kind: match[1] as DocKind, slug: match[2] } : null;
}

export interface BundleListedDoc {
  kind: DocKind;
  slug: string;
  title: string;
  summary: string;
  /** `/blog/<slug>` 또는 `/projects/<slug>` */
  permalink: string;
  /** 글이 속한 프로젝트 slug. 프로젝트 카드를 고를 때 쓴다 */
  project?: string;
  // 섹션 목록은 묶음에 넣지 않는다. 글 57편을 모두 발행하면 섹션 제목만으로 약 3만 8천 토큰이라 상한(2만)을
  // 넘는다(2026-12-03 .velite 로 잰 값). 모델이 list_sections 도구로 문서 하나의 목차를 가져간다
}

export interface BundleFaq {
  slug: string;
  question: string;
  answerText: string;
  /** 칩으로 내보내는 FAQ. 제안 목록이 이것을 고른다 */
  chip: boolean;
  order: number;
}

export interface BundleExpression {
  slug: string;
  text: string;
  /** 승인한 날. 인용할 때 배지와 함께 붙는다(C9K-406 결정 7) */
  approvedAt: string;
}

export interface BundleAbout {
  id: string;
  text: string;
}

export interface PublicBundle {
  v: typeof PUBLIC_CORPUS_VERSION;
  /** 업로드가 잰 묶음의 토큰 수(어림). BUNDLE_TOKEN_LIMIT 를 넘으면 업로드가 실패한다 */
  tokens: number;
  docs: BundleListedDoc[];
  faqs: BundleFaq[];
  expressions: BundleExpression[];
  about: BundleAbout[];
}

export interface PublicDoc {
  v: typeof PUBLIC_CORPUS_VERSION;
  kind: DocKind;
  slug: string;
  title: string;
  permalink: string;
  sections: { id: string; title: string }[];
  /** section 은 sections 의 id. 첫 제목 앞의 문단은 빈 문자열이다 */
  paragraphs: { id: string; section: string; text: string }[];
}

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";

/** 저장소에서 읽은 묶음을 믿지 않고 검사한다. 판이 다르거나 모양이 아니면 null */
export function parseBundle(x: unknown): PublicBundle | null {
  if (!isRecord(x) || x.v !== PUBLIC_CORPUS_VERSION) return null;
  if (![x.docs, x.faqs, x.expressions, x.about].every(Array.isArray)) return null;
  const docsOk = (x.docs as unknown[]).every(
    (d) =>
      isRecord(d) &&
      isDocKind(d.kind) &&
      isStr(d.slug) &&
      isStr(d.title) &&
      isStr(d.permalink),
  );
  const faqsOk = (x.faqs as unknown[]).every((f) => isRecord(f) && isStr(f.slug) && isStr(f.question) && isStr(f.answerText));
  const exprOk = (x.expressions as unknown[]).every((e) => isRecord(e) && isStr(e.slug) && isStr(e.text) && isStr(e.approvedAt));
  const aboutOk = (x.about as unknown[]).every((a) => isRecord(a) && isStr(a.id) && isStr(a.text));
  return docsOk && faqsOk && exprOk && aboutOk ? (x as unknown as PublicBundle) : null;
}

export function parseDoc(x: unknown): PublicDoc | null {
  if (!isRecord(x) || x.v !== PUBLIC_CORPUS_VERSION) return null;
  if (!isDocKind(x.kind) || !isStr(x.slug) || !isStr(x.title) || !isStr(x.permalink)) return null;
  if (!Array.isArray(x.sections) || !Array.isArray(x.paragraphs)) return null;
  const ok = (x.paragraphs as unknown[]).every((p) => isRecord(p) && isStr(p.id) && isStr(p.section) && isStr(p.text));
  return ok ? (x as unknown as PublicDoc) : null;
}
