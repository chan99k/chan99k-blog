/**
 * 채팅이 근거로 쓰는 공개 자료의 모양(ADR-045 결정 2, C9K-432).
 *
 * CORPUS KV 의 `public:` 접두사 아래에 있다. 빌드(velite prepare 가 부르는 PublicCorpusBuild.ts 의 buildPublicCorpus)가
 * `status: published` 인 것만 이 모양으로 만들어 `.velite/public-corpus.json` 에 쓰고, 업로드는 그 키를 쓰고 지우기만 한다.
 * 모양을 바꾸면 PUBLIC_CORPUS_VERSION 을 올린다. 더하기만 하는 선택 필드(예: 문단 origin)는 판을 올리지 않는다.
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

/**
 * 문단의 원본 위치가 어디에 있는가. `site` 는 이 블로그의 문단, `github` 는 GitHub 의 PR 이나 커밋이다(조각 5).
 * 이 배열이 정본이다
 */
export const ORIGIN_WHERE = ["site", "github"] as const;
export type OriginWhere = (typeof ORIGIN_WHERE)[number];

/**
 * 근거 문단의 원본 위치(설계 6절 후보 1). 빌드(velite)가 문단마다 풀어 두고, 인용과 출처 패널은 옮기기만 한다.
 * FAQ, 승인 표현, 소개처럼 원문 페이지가 없는 출처에는 없다
 */
export interface Origin {
  /** 원본으로 가는 주소. 블로그 문단은 `/blog/<slug>#<문단 id>`, GitHub 은 절대 주소 */
  url: string;
  where: OriginWhere;
  /** 사본을 가져온 날(YYYY-MM-DD). 수집한 사본에만 있다 */
  capturedAt?: string;
}

export interface PublicParagraph {
  id: string;
  /** sections 의 id. 첫 제목 앞의 문단은 빈 문자열이다 */
  section: string;
  text: string;
  /** 없으면 원본 링크가 없는 문단이다. 이 필드가 생기기 전에 올린 자료도 그렇게 읽는다 */
  origin?: Origin;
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
  /** 빌드가 잰 묶음의 토큰 수(어림). BUNDLE_TOKEN_LIMIT 를 넘으면 빌드가 실패한다 */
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
  paragraphs: PublicParagraph[];
}

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";

const isOrigin = (x: unknown): x is Origin =>
  isRecord(x) &&
  isStr(x.url) &&
  (ORIGIN_WHERE as readonly unknown[]).includes(x.where) &&
  (x.capturedAt === undefined || isStr(x.capturedAt));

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
  // origin 은 없어도 된다(원본 없음). 있는데 모양이 틀리면 빌드의 버그라 문서를 받지 않는다
  const ok = (x.paragraphs as unknown[]).every(
    (p) => isRecord(p) && isStr(p.id) && isStr(p.section) && isStr(p.text) && (p.origin === undefined || isOrigin(p.origin)),
  );
  return ok ? (x as unknown as PublicDoc) : null;
}
