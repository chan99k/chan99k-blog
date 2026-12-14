/**
 * 인용 별칭(ADR-045, C9K-432). 모델은 문단 id 를 모른다. 서버가 자료의 문단마다 짧은 별칭(`b3`, `s1`)을 붙여
 * 보여 주고, 모델은 답 안에 `[[b3]]` 처럼 별칭으로 인용한다. 서버는 이번 턴에 자기가 발급한 별칭만 받아들여
 * 문단 id 로 바꾼다. 발급하지 않은 별칭은 지어낸 인용이라 버리고 표시한다.
 *
 * 별칭이 짧은 이유: 문단 id(`p-<섹션 id>-<순번>`)는 길고 모델이 비슷한 id 를 지어내기 쉽다. 짧은 별칭은 표에 없으면
 * 바로 드러난다. 항상 붙는 묶음의 별칭은 묶음 순서로 정해져 턴마다 같다(프롬프트 캐시가 깨지지 않는다).
 */
import { DOC_KINDS, type BundleExpression, type BundleFaq, type Origin, type PublicBundle, type PublicDoc } from "./PublicCorpus";

/** 인용이 가리킬 수 있는 출처의 종류. 자료 문서 종류에 묶음 안의 자료(FAQ, 승인 표현, 소개)를 더한 것이다 */
export const SOURCE_KINDS = [...DOC_KINDS, "faq", "expression", "about"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** 별칭이 가리키는 문단 하나 */
export interface CiteTarget {
  kind: SourceKind;
  /** 글이나 프로젝트의 slug. FAQ 와 승인 표현은 그 파일의 slug, 소개는 "about" */
  slug: string;
  title: string;
  /**
   * 원본으로 가는 경로. 자료 문단은 origin.url 을 옮긴 값이고, origin 이 없으면 빈 문자열이다(원본 링크 없음).
   * FAQ, 승인 표현, 소개는 아직 `/#<id>` 다. 출처 패널이 origin 으로 그리게 되면(조각 3) 걷는다
   */
  url: string;
  /** 문단의 원본 위치. 빌드가 풀어 둔 값을 그대로 옮긴다. 주소를 여기서 만들지 않는다 */
  origin?: Origin;
  /** 문단 id. 기록에 남는 값이다 */
  pid: string;
  sectionId: string;
  sectionTitle: string;
  /** 문단의 글자. 숫자 비교에 쓴다 */
  text: string;
  /** 출처 패널이 보여 줄 섹션의 문단들 */
  paragraphs: { id: string; text: string }[];
  /** 승인 표현은 배지와 승인한 날을 붙인다 */
  approvedAt?: string;
}

export type AliasTable = ReadonlyMap<string, CiteTarget>;

/** 답 본문의 조각. 프리셋 답(src/lib/faq.ts 의 AnswerInline)과 같은 모양이다 */
export type AnswerInline = { t: "text"; v: string } | { t: "cite"; n: number };

/** 답이 가리키는 출처. 프리셋 답의 FaqSource 와 같은 모양에 kind 가 넓어지고 approvedAt 이 붙었다 */
export interface ChatSource {
  n: number;
  kind: SourceKind;
  title: string;
  url: string;
  pid: string;
  sectionId: string;
  sectionTitle: string;
  paragraphs: { id: string; text: string }[];
  approvedAt?: string;
  /** 원본 위치. CiteTarget.origin 을 그대로 옮긴다 */
  origin?: Origin;
}

export const ALIAS_MARK = /\[\[([a-z][0-9]{1,3})\]\]/g;

const faqTarget = (f: BundleFaq): CiteTarget => {
  const pid = `faq-${f.slug}`;
  return {
    kind: "faq",
    slug: f.slug,
    title: f.question,
    url: `/#${pid}`,
    pid,
    sectionId: "",
    sectionTitle: f.question,
    text: f.answerText,
    paragraphs: [{ id: pid, text: f.answerText }],
  };
};

const expressionTarget = (e: BundleExpression): CiteTarget => {
  const pid = `expr-${e.slug}`;
  return {
    kind: "expression",
    slug: e.slug,
    title: "직접 쓴 답변",
    url: `/#${pid}`,
    pid,
    sectionId: "",
    sectionTitle: "직접 쓴 답변",
    text: e.text,
    paragraphs: [{ id: pid, text: e.text }],
    approvedAt: e.approvedAt,
  };
};

/**
 * 항상 붙는 묶음의 별칭. 소개 문단, FAQ, 승인 표현 순서로 b1 부터 붙인다. 글 목록은 인용 대상이 아니다
 * (제목과 요약은 문단이 아니다). 글의 문단은 도구로 가져올 때 s 별칭을 받는다.
 */
export function bundleAliases(bundle: PublicBundle): Map<string, CiteTarget> {
  const about = bundle.about.map<CiteTarget>((a) => ({
    kind: "about",
    slug: "about",
    title: "소개",
    url: `/#${a.id}`,
    pid: a.id,
    sectionId: "",
    sectionTitle: "소개",
    text: a.text,
    paragraphs: bundle.about.map((p) => ({ id: p.id, text: p.text })),
  }));
  const targets = [...about, ...bundle.faqs.map(faqTarget), ...bundle.expressions.map(expressionTarget)];
  return new Map(targets.map((t, i) => [`b${i + 1}`, t]));
}

/**
 * 도구로 가져온 섹션 하나의 문단에 별칭을 붙여 table 에 더한다. 별칭은 s1 부터 이번 턴 안에서 이어진다.
 * 돌려주는 값은 [별칭, 문단] 목록이다. 섹션이 없으면 빈 목록이다.
 */
export function issueSectionAliases(
  table: Map<string, CiteTarget>,
  doc: PublicDoc,
  sectionId: string,
): Array<[string, CiteTarget]> {
  const section = doc.sections.find((s) => s.id === sectionId) ?? (sectionId === "" ? { id: "", title: "" } : null);
  if (!section) return [];
  return issueParagraphAliases(
    table,
    doc,
    doc.paragraphs.filter((p) => p.section === section.id).map((p) => p.id),
  );
}

/**
 * 문단 id 로 별칭을 준다. 선택 첨부(조각 6)가 고른 문단을 인용할 수 있게 쓴다. 별칭이 가리키는 것은 자료의 문단
 * 전체다(브라우저가 보낸 글자가 아니다). 같은 문단을 다시 받으면 이미 준 별칭을 쓴다. 없는 id 는 건너뛴다
 */
export function issueParagraphAliases(
  table: Map<string, CiteTarget>,
  doc: PublicDoc,
  pids: readonly string[],
): Array<[string, CiteTarget]> {
  let next = [...table.keys()].filter((k) => k.startsWith("s")).length + 1;
  const issued: Array<[string, CiteTarget]> = [];
  for (const pid of pids) {
    const p = doc.paragraphs.find((x) => x.id === pid);
    if (!p) continue;
    // 같은 문단을 두 번 가져오면 이미 준 별칭을 다시 쓴다
    const existing = [...table.entries()].find(([, t]) => t.kind === doc.kind && t.slug === doc.slug && t.pid === p.id);
    if (existing) {
      issued.push(existing);
      continue;
    }
    const sectionTitle = p.section === "" ? "" : (doc.sections.find((s) => s.id === p.section)?.title ?? "");
    const paragraphs = doc.paragraphs.filter((x) => x.section === p.section).map((x) => ({ id: x.id, text: x.text }));
    const alias = `s${next++}`;
    const target: CiteTarget = {
      kind: doc.kind,
      slug: doc.slug,
      title: doc.title,
      url: p.origin?.url ?? "",
      ...(p.origin ? { origin: p.origin } : {}),
      pid: p.id,
      sectionId: p.section,
      sectionTitle,
      text: p.text,
      paragraphs,
    };
    table.set(alias, target);
    issued.push([alias, target]);
  }
  return issued;
}

export interface ResolvedText {
  blocks: AnswerInline[][];
  sources: ChatSource[];
  /** 인용한 문단(중복 없이 처음 나온 순서) */
  cited: CiteTarget[];
  /** 표에 없는 별칭. 지어낸 인용이라 버렸다 */
  unknownAliases: string[];
  /** 인용 표시를 걷어 낸 글자 */
  plain: string;
}

/**
 * 모델의 글자에서 별칭을 검증해 번호 칩으로 바꾼다. 같은 문단은 같은 번호다(프리셋 답과 같은 규칙).
 * 문단은 빈 줄로 가른다.
 */
export function resolveCitations(text: string, table: AliasTable): ResolvedText {
  const numberOf = new Map<string, number>();
  const sources: ChatSource[] = [];
  const cited: CiteTarget[] = [];
  const unknown = new Set<string>();

  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.replace(ALIAS_MARK, "").trim() !== "");

  const blocks = paragraphs.map((paragraph) => {
    const parts: AnswerInline[] = [];
    let last = 0;
    for (const match of paragraph.matchAll(ALIAS_MARK)) {
      const before = paragraph.slice(last, match.index);
      if (before) pushText(parts, before);
      last = (match.index ?? 0) + match[0].length;
      const target = table.get(match[1]);
      if (!target) {
        unknown.add(match[1]);
        continue;
      }
      const key = `${target.kind}:${target.slug}#${target.pid}`;
      let n = numberOf.get(key);
      if (n === undefined) {
        n = sources.length + 1;
        numberOf.set(key, n);
        cited.push(target);
        sources.push({
          n,
          kind: target.kind,
          title: target.title,
          url: target.url,
          pid: target.pid,
          sectionId: target.sectionId,
          sectionTitle: target.sectionTitle,
          paragraphs: target.paragraphs,
          ...(target.approvedAt ? { approvedAt: target.approvedAt } : {}),
          ...(target.origin ? { origin: target.origin } : {}),
        });
      }
      // 같은 자리에 같은 번호가 이어지면 하나만 둔다
      const prev = parts.at(-1);
      if (!(prev?.t === "cite" && prev.n === n)) parts.push({ t: "cite", n });
    }
    const rest = paragraph.slice(last);
    if (rest) pushText(parts, rest);
    return trimEdges(parts);
  });

  return {
    blocks,
    sources,
    cited,
    unknownAliases: [...unknown],
    plain: paragraphs.map((p) => p.replace(ALIAS_MARK, "")).join("\n\n"),
  };
}

function pushText(parts: AnswerInline[], v: string) {
  const prev = parts.at(-1);
  if (prev?.t === "text") prev.v += v;
  else parts.push({ t: "text", v });
}

/** 칩 앞의 공백("문장 [[b1]]")을 걷고 문단 앞뒤 공백을 정리한다 */
function trimEdges(parts: AnswerInline[]): AnswerInline[] {
  const out = parts.map((p, i) => {
    if (p.t !== "text") return p;
    let v = p.v;
    if (parts[i + 1]?.t === "cite") v = v.replace(/\s+$/, "");
    return { t: "text" as const, v };
  });
  const first = out[0];
  if (first?.t === "text") first.v = first.v.replace(/^\s+/, "");
  const last = out.at(-1);
  if (last?.t === "text") last.v = last.v.replace(/\s+$/, "");
  return out.filter((p) => p.t !== "text" || p.v !== "");
}

/**
 * 스트리밍 중에 인용 표시와 미응답 표시를 걷어 낸다. 표시가 덩어리 사이에 잘려 올 수 있으므로,
 * 아직 닫히지 않은 `[` 나 `<` 부터는 붙잡아 두었다가 다음 덩어리에서 판단한다. 글자는 최종 답에서
 * 다시 만들어지므로(resolveCitations) 여기서는 화면에 표시 문법이 비치지 않게만 한다.
 */
export function createMarkStripper(): { push(chunk: string): string; flush(): string } {
  let held = "";
  const MARKS = /\[\[[a-z][0-9]{1,3}\]\]|<\/?unanswered\s*\/?>/g;
  const PARTIAL_CITE = /^\[(?:\[(?:[a-z][0-9]{0,3}\]?)?)?$/;
  const TAGS = ["<unanswered/>", "<unanswered />", "<unanswered>", "</unanswered>"];
  /** 이 꼬리가 아직 덜 온 표시일 수 있는가 */
  const mayBeMark = (tail: string) => PARTIAL_CITE.test(tail) || TAGS.some((t) => t.startsWith(tail));
  return {
    push(chunk) {
      held = (held + chunk).replace(MARKS, "");
      // 가장 앞에서 시작하는 "덜 온 표시"부터 붙잡는다. `[[s` 를 `[` 하나만 붙잡으면 앞의 `[` 가 새어 나간다
      for (let i = Math.max(0, held.length - 16); i < held.length; i++) {
        if ((held[i] === "[" || held[i] === "<") && mayBeMark(held.slice(i))) {
          const out = held.slice(0, i);
          held = held.slice(i);
          return out;
        }
      }
      const out = held;
      held = "";
      return out;
    },
    flush() {
      const out = held.replace(MARKS, "");
      held = "";
      return out;
    },
  };
}
