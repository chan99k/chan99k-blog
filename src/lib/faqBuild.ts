/**
 * FAQ 의 답을 빌드 때 풀어 놓는다(C9K-401 결정 5, C9K-409 결정 6, C9K-428).
 *
 * 답 본문에서 글이나 프로젝트 소개를 가리키는 링크가 출처다. 빌드가 그 링크를 문단 id 로 바꾸고
 * 문장 안의 번호 칩과 출처 목록으로 만든다. 가리킨 글이 없거나 발행 전이면 빌드가 실패한다.
 * velite.config.ts 의 `prepare` 가 부르고, 테스트가 같은 함수를 직접 부른다. `.velite` 를 import 하지 않는다.
 *
 * 출처의 주소는 가리킨 문단의 origin(velite 가 풀어 둔 원본 위치)을 옮긴다. 여기서 주소를 만들지 않는다.
 *
 * 링크 모양: `[글자](/blog/<slug>#<앵커>)` 또는 `[글자](/projects/<slug>#<앵커>)`.
 * 앵커가 문단 id 면 그 문단, 섹션 id(제목 id)면 그 섹션의 첫 문단을 가리킨다.
 * 링크 글자는 문장에 그대로 남고 그 바로 뒤에 번호 칩이 붙는다. 칩을 문장 끝에 두려면 링크를 문장 끝에 쓴다.
 * 그 밖의 링크(외부 주소)는 출처가 아니라서 글자만 남긴다. 강조와 코드 표시도 글자만 남긴다.
 */
import type { AnswerInline, FaqSource } from "./faq";
import type { Origin } from "@interview-domain/chat/PublicCorpus";
import type { DocParagraph, DocSection } from "./paragraphs";

export interface SourceDoc {
  kind: "post" | "project";
  slug: string;
  title: string;
  /** `/blog/<slug>` 또는 `/projects/<slug>` */
  permalink: string;
  /** 글은 status 가 published, 프로젝트는 draft 가 아님 */
  published: boolean;
  /** 마지막으로 고친 날. 글은 updatedAt 이 없으면 publishedAt. 프로젝트는 없다 */
  updatedAt?: string;
  sections: DocSection[];
  /** origin 은 velite 가 문단마다 풀어 둔 원본 위치다. 출처 주소는 이 값을 옮기기만 한다 */
  paragraphs: (DocParagraph & { origin: Origin })[];
}

export interface FaqInput {
  slug: string;
  question: string;
  scope: "all" | "project";
  project?: string;
  status: "published" | "draft";
  updatedAt: string;
  /** 본문(frontmatter 를 뺀 마크다운) */
  raw: string;
}

export interface FaqResolved {
  slug: string;
  blocks: AnswerInline[][];
  sources: FaqSource[];
  /** 번호 칩 없이 글자만 이은 답. CORPUS 로 올라가는 본문이다 */
  answerText: string;
}

const LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;

/** 강조, 코드 표시를 걷는다. 링크는 건드리지 않는다 */
function plain(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1");
}

interface ParsedHref {
  kind: "post" | "project";
  slug: string;
  anchor: string | null;
}

function parseHref(href: string): ParsedHref | null {
  const match = href.match(/^\/(blog|projects)\/([^/#?]+)\/?(?:#(.*))?$/);
  if (!match) return null;
  const safeDecode = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  return {
    kind: match[1] === "blog" ? "post" : "project",
    slug: safeDecode(match[2]),
    anchor: match[3] ? safeDecode(match[3]) : null,
  };
}

/** 이 FAQ 가 가리키는 글이 FAQ 보다 나중에 고쳐졌는가 */
const editedAfter = (docDate: string | undefined, faqDate: string) =>
  docDate !== undefined && docDate.slice(0, 10) > faqDate.slice(0, 10);

function resolveOne(
  faq: FaqInput,
  docs: readonly SourceDoc[],
  errors: string[],
  warnings: string[],
): FaqResolved {
  const strict = faq.status === "published";
  // 발행된 FAQ 의 오류는 빌드를 멈추고, draft 의 오류는 경고로만 남긴다(작성 중에는 아직 없는 글을 가리킬 수 있다)
  const fail = (message: string) => (strict ? errors : warnings).push(`FAQ '${faq.slug}': ${message}`);

  if (faq.scope === "project") {
    const target = faq.project ? docs.find((d) => d.kind === "project" && d.slug === faq.project) : undefined;
    if (!faq.project) fail("scope 가 project 인데 project 가 비어 있습니다.");
    else if (!target) fail(`project '${faq.project}' 를 찾을 수 없습니다.`);
    else if (!target.published && strict) fail(`project '${faq.project}' 는 발행되지 않았습니다.`);
  }

  const sources: FaqSource[] = [];
  const numberOf = new Map<string, number>();

  const cite = (href: string): number | null => {
    const target = parseHref(href);
    if (!target) return null;
    const where = `'${href}'`;
    const doc = docs.find((d) => d.kind === target.kind && d.slug === target.slug);
    if (!doc) {
      fail(`${where} 를 찾을 수 없습니다.`);
      return null;
    }
    if (!doc.published) {
      fail(`${where} 는 발행되지 않은 문서입니다.`);
      if (strict) return null;
    }
    if (!target.anchor) {
      fail(`${where} 에 문단 id 나 섹션 id 가 없습니다. 출처는 문단까지 가리켜야 합니다.`);
      return null;
    }

    const byId = doc.paragraphs.find((p) => p.id === target.anchor);
    const isSection = doc.sections.some((s) => s.id === target.anchor);
    const paragraph = byId ?? (isSection ? doc.paragraphs.find((p) => p.section === target.anchor) : undefined);
    if (!paragraph && isSection) {
      // 바로 아래에 소제목만 있는 섹션처럼 문단이 하나도 없는 섹션이다. 앵커가 틀린 것이 아니다
      fail(`${where} 의 섹션 '${target.anchor}' 는 문단이 없는 섹션입니다. 그 아래 소제목의 문단이나 문단 id 를 가리키세요.`);
      return null;
    }
    if (!paragraph) {
      const available = doc.paragraphs.slice(0, 8).map((p) => p.id).join(", ");
      fail(`${where} 의 앵커 '${target.anchor}' 에 해당하는 문단이나 섹션이 없습니다. 있는 문단: ${available || "(없음)"}`);
      return null;
    }

    const key = `${doc.kind}:${doc.slug}#${paragraph.id}`;
    const existing = numberOf.get(key);
    if (existing) return existing;

    const section = doc.sections.find((s) => s.id === paragraph.section);
    const n = sources.length + 1;
    numberOf.set(key, n);
    sources.push({
      n,
      kind: doc.kind,
      title: doc.title,
      url: paragraph.origin.url,
      origin: paragraph.origin,
      pid: paragraph.id,
      sectionId: paragraph.section,
      sectionTitle: section?.title ?? "",
      paragraphs: doc.paragraphs.filter((p) => p.section === paragraph.section).map((p) => ({ id: p.id, text: p.text })),
    });
    if (editedAfter(doc.updatedAt, faq.updatedAt)) {
      warnings.push(
        `FAQ '${faq.slug}': '${doc.slug}' 가 FAQ(${faq.updatedAt.slice(0, 10)})보다 나중에 고쳐졌습니다(${doc.updatedAt?.slice(0, 10)}). 답이 아직 맞는지 확인하세요.`,
      );
    }
    return n;
  };

  const blocks: AnswerInline[][] = faq.raw
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      const flat = chunk.replace(/\s*\n\s*/g, " ");
      const inlines: AnswerInline[] = [];
      let buffer = "";
      let last = 0;
      const flush = () => {
        if (buffer.length > 0) inlines.push({ t: "text", v: buffer });
        buffer = "";
      };
      for (const m of flat.matchAll(LINK)) {
        buffer += plain(flat.slice(last, m.index));
        buffer += plain(m[1]);
        last = (m.index ?? 0) + m[0].length;
        const n = cite(m[2]);
        if (n !== null) {
          flush();
          inlines.push({ t: "cite", n });
        }
      }
      buffer += plain(flat.slice(last));
      flush();
      return inlines;
    });

  const answerText = blocks
    .map((block) => block.map((x) => (x.t === "text" ? x.v : "")).join(""))
    .join("\n\n");

  return { slug: faq.slug, blocks, sources, answerText };
}

/**
 * 모든 FAQ 의 출처를 푼다. 발행된 FAQ 에 오류가 하나라도 있으면 모아서 한 번에 던진다.
 * 경고(draft 의 오류, 답보다 나중에 고쳐진 글)는 던지지 않고 돌려준다.
 */
export function resolveFaqs(
  faqs: readonly FaqInput[],
  docs: readonly SourceDoc[],
): { resolved: FaqResolved[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const resolved = faqs.map((faq) => resolveOne(faq, docs, errors, warnings));
  if (errors.length > 0) {
    throw new Error(`FAQ 의 출처를 풀 수 없습니다:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  }
  return { resolved, warnings };
}
