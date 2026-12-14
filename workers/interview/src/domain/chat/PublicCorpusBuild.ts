/**
 * 채팅이 근거로 쓰는 공개 자료를 만든다(설계 6절 후보 4). 빌드(velite.config.ts 의 prepare)가 이 함수를 불러
 * 결과를 `.velite/public-corpus.json` 에 쓰고, 업로드(workers/interview/scripts/upload-corpus.mjs)는 그 키를 KV 에 쓰고
 * 남은 `public:` 키를 지우기만 한다. 그래서 공개 경계와 묶음 상한 검사가 배포 전 build 잡에서 걸린다.
 *
 * KV 도 파일도 모르는 순수 함수다. 모양의 정본은 PublicCorpus.ts 이고, 워커 테스트가 이 결과를 parseBundle,
 * parseDoc 으로 다시 읽어 본다(왕복 테스트).
 *
 * 공개 경계: 글과 FAQ, 승인 표현은 `status: published`, 프로젝트는 `draft: true` 가 아닌 것(ADR-045 결정 2).
 */
import { BUNDLE_TOKEN_LIMIT } from "./ChatLimits";
import { CHARS_PER_TOKEN } from "./Estimates";
import {
  BUNDLE_KEY,
  PUBLIC_CORPUS_VERSION,
  docKey,
  type BundleListedDoc,
  type DocKind,
  type PublicBundle,
  type PublicDoc,
  type PublicParagraph,
} from "./PublicCorpus";

/** 프롬프트에서 항목 하나마다 붙는 꾸밈(별칭, 줄바꿈, 구분자)의 어림 */
const ITEM_OVERHEAD_CHARS = 12;

/** velite 산출물에서 쓰는 만큼의 모양. 남는 필드는 무시한다 */
interface SourceDocInput {
  slug: string;
  title: string;
  summary?: string;
  permalink: string;
  sections?: readonly { id: string; title: string }[];
  /** 문단의 origin 은 빌드가 풀어 둔 값이다. 여기서 만들지 않고 옮기기만 한다 */
  paragraphs?: readonly PublicParagraph[];
}

export interface PublicCorpusInput {
  posts: readonly (SourceDocInput & { status: string; project?: string })[];
  projects?: readonly (SourceDocInput & { draft?: boolean })[];
  faqs?: readonly {
    slug: string;
    status: string;
    question: string;
    answerText?: string;
    chip?: boolean;
    order?: number;
  }[];
  expressions?: readonly { slug: string; status: string; raw?: string; approvedAt: string }[];
  /** 소개 문단. 소유자가 쓰는 중이라 지금은 비어 있다 */
  about?: readonly { id: string; text: string }[];
}

export type PublicCorpusEntry = { key: string; value: PublicBundle | PublicDoc };

export interface PublicCorpus {
  /** 묶음의 토큰 수(어림). bundle.tokens 와 같다 */
  tokens: number;
  /** 묶음이 먼저, 그다음 프로젝트, 글 순서 */
  entries: PublicCorpusEntry[];
}

/** 묶음의 크기(토큰 어림). 모델에 들어가는 글자만 센다. ChatPrompt 의 renderBundle 과 같은 항목을 센다 */
export function measureBundle(bundle: Omit<PublicBundle, "tokens" | "v">): number {
  const strings = [
    ...bundle.about.map((a) => a.text),
    ...bundle.faqs.flatMap((f) => [f.question, f.answerText]),
    ...bundle.expressions.map((e) => e.text),
    ...bundle.docs.flatMap((d) => [d.kind, d.slug, d.title, d.summary]),
  ];
  const items = bundle.about.length + bundle.faqs.length + bundle.expressions.length + bundle.docs.length;
  const chars = strings.reduce((n, s) => n + [...(s ?? "")].length, 0) + items * ITEM_OVERHEAD_CHARS;
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

const docOf = (kind: DocKind, d: SourceDocInput): PublicDoc => ({
  v: PUBLIC_CORPUS_VERSION,
  kind,
  slug: d.slug,
  title: d.title,
  permalink: d.permalink,
  sections: (d.sections ?? []).map((s) => ({ id: s.id, title: s.title })),
  paragraphs: (d.paragraphs ?? []).map((p) => ({
    id: p.id,
    section: p.section,
    text: p.text,
    ...(p.origin ? { origin: p.origin } : {}),
  })),
});

/**
 * 발행된 것만 담아 공개 자료를 만든다. 묶음이 BUNDLE_TOKEN_LIMIT 를 넘으면 던진다(빌드를 멈춘다).
 */
export function buildPublicCorpus(input: PublicCorpusInput): PublicCorpus {
  const posts = input.posts.filter((p) => p.status === "published");
  const projects = (input.projects ?? []).filter((p) => p.draft !== true);
  const faqs = (input.faqs ?? []).filter((f) => f.status === "published");
  const expressions = (input.expressions ?? []).filter((e) => e.status === "published");
  const publishedProjects = new Set(projects.map((p) => p.slug));

  const listed = (kind: DocKind, d: SourceDocInput & { project?: string }): BundleListedDoc => ({
    kind,
    slug: d.slug,
    title: d.title,
    summary: d.summary ?? "",
    permalink: d.permalink,
    // 발행되지 않은 프로젝트를 가리키면 카드가 draft 프로젝트를 보이게 된다. 빼 둔다
    ...(kind === "post" && d.project && publishedProjects.has(d.project) ? { project: d.project } : {}),
    // 섹션 목록은 넣지 않는다(문서 키에 있다). 글 57편의 섹션 제목만으로 상한을 넘는다(2026-12-03 측정)
  });

  const content = {
    docs: [...projects.map((p) => listed("project", p)), ...posts.map((p) => listed("post", p))],
    faqs: faqs.map((f) => ({
      slug: f.slug,
      question: f.question,
      answerText: f.answerText ?? "",
      chip: f.chip === true,
      order: f.order ?? 100,
    })),
    expressions: expressions.map((e) => ({ slug: e.slug, text: (e.raw ?? "").trim(), approvedAt: e.approvedAt })),
    about: (input.about ?? []).map((a) => ({ id: a.id, text: a.text })),
  };
  const tokens = measureBundle(content);
  if (tokens > BUNDLE_TOKEN_LIMIT) {
    throw new Error(
      `항상 붙는 묶음이 약 ${tokens}토큰으로 상한 ${BUNDLE_TOKEN_LIMIT}토큰을 넘습니다. FAQ 나 승인 표현을 줄이거나 상한을 다시 정하세요.`,
    );
  }
  const bundle: PublicBundle = { v: PUBLIC_CORPUS_VERSION, tokens, ...content };

  const docs = [...projects.map((p) => docOf("project", p)), ...posts.map((p) => docOf("post", p))];
  return {
    tokens,
    entries: [{ key: BUNDLE_KEY, value: bundle }, ...docs.map((d) => ({ key: docKey(d), value: d }))],
  };
}
