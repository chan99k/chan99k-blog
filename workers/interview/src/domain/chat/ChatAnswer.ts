/**
 * 답의 조립(ADR-045 결정 8, C9K-409). 모델은 내용(글과 인용 별칭)만 내고, 화면 구성은 서버가 정해진 부품
 * 여섯 개로 만든다: 글, 출처 묶음, 프로젝트 카드, 리포트 카드, 알림 줄, 제안 목록.
 * 서버가 만든 부품도 검사한다. 검사에 실패하면 글로만 보여 준다(C9K-417 처럼 꼬리 하나가 화면을 깨지 않게).
 *
 * 글과 출처의 모양은 프리셋 답(src/lib/faq.ts 의 blocks, sources)과 같다. 화면은 프리셋과 모델 답을 같은 부품으로
 * 그린다. 렌더러 선택(A2UI 공식 렌더러 여부)은 Estimates.ts 의 A2UI_OFFICIAL_RENDERER 가정을 본다.
 */
import { resolveCitations, type AliasTable, type AnswerInline, type ChatSource, type CiteTarget } from "./Citation";
import { uncheckedNumbers } from "./NumberCheck";
import type { PublicBundle } from "./PublicCorpus";

export const CHAT_ANSWER_VERSION = 1;

export const UNANSWERED_MARK = /<unanswered\s*\/?>/i;

export type NoticeCode =
  | "uncited"
  | "unverified_numbers"
  | "invalid_citations"
  | "unanswered"
  | "fallback";

export type ChatPart =
  | { kind: "text"; blocks: AnswerInline[][] }
  | { kind: "sources"; sources: ChatSource[] }
  | { kind: "projectCard"; slug: string; title: string; summary: string; url: string }
  /** 종료 리포트의 네 항목. 이 조각(5)에서는 만들지 않는다. 부품 목록과 검사만 먼저 둔다 */
  | { kind: "reportCard"; items: { label: string; text: string }[] }
  | { kind: "notice"; code: NoticeCode; text: string }
  | { kind: "suggestions"; items: { id: string; question: string }[] };

export interface ChatAnswer {
  v: typeof CHAT_ANSWER_VERSION;
  /** 자료로 답했는가. false 면 답하지 못한 질문이다 */
  answered: boolean;
  parts: ChatPart[];
}

export interface AssembledAnswer {
  answer: ChatAnswer;
  /** 기록에 남길 인용(글 slug 와 문단 id) */
  cited: CiteTarget[];
  unanswered: boolean;
}

const SUGGESTION_LIMIT = 3;
const MAX_PROJECT_CARDS = 1;

function notice(code: NoticeCode, extra?: string): ChatPart {
  const text: Record<NoticeCode, string> = {
    uncited: "이 답에는 출처가 없습니다. 공개된 글로 확인되지 않은 내용일 수 있습니다.",
    unverified_numbers: `확인 필요: 인용한 문단에서 찾지 못한 숫자가 있습니다 (${extra ?? ""}).`,
    invalid_citations: "확인할 수 없는 인용을 뺐습니다.",
    unanswered: "공개된 자료에서 답을 찾지 못했습니다. 아래 질문은 바로 답할 수 있습니다.",
    fallback: "답의 구성을 확인하지 못해 글로만 보여 드립니다.",
  };
  return { kind: "notice", code, text: text[code] };
}

function suggestions(bundle: PublicBundle, question: string): ChatPart | null {
  const asked = question.trim();
  const items = bundle.faqs
    .filter((f) => f.chip && f.question.trim() !== asked)
    .sort((a, b) => a.order - b.order)
    .slice(0, SUGGESTION_LIMIT)
    .map((f) => ({ id: f.slug, question: f.question }));
  return items.length > 0 ? { kind: "suggestions", items } : null;
}

/** 인용한 글이나 프로젝트에서 프로젝트 카드를 고른다. 처음 인용한 것의 프로젝트 하나다 */
function projectCards(bundle: PublicBundle, cited: CiteTarget[]): ChatPart[] {
  const slugs: string[] = [];
  for (const c of cited) {
    const project =
      c.kind === "project"
        ? c.slug
        : c.kind === "post"
          ? bundle.docs.find((d) => d.kind === "post" && d.slug === c.slug)?.project
          : undefined;
    if (project && !slugs.includes(project)) slugs.push(project);
  }
  return slugs.slice(0, MAX_PROJECT_CARDS).flatMap((slug) => {
    const doc = bundle.docs.find((d) => d.kind === "project" && d.slug === slug);
    return doc ? [{ kind: "projectCard" as const, slug, title: doc.title, summary: doc.summary, url: doc.permalink }] : [];
  });
}

/**
 * 모델의 글자를 답으로 조립한다.
 * evidenceExtra 는 숫자 비교에서 근거로 쳐 주는 글자다(질문). 질문에 있던 숫자를 되풀이한 것은 지어낸 것이 아니다.
 */
export function assembleAnswer(input: {
  raw: string;
  table: AliasTable;
  bundle: PublicBundle;
  question: string;
}): AssembledAnswer {
  const unansweredMark = UNANSWERED_MARK.test(input.raw);
  const text = input.raw.replace(new RegExp(UNANSWERED_MARK.source, "gi"), "");
  const resolved = resolveCitations(text, input.table);
  const suggest = suggestions(input.bundle, input.question);

  if (unansweredMark || resolved.plain.trim() === "") {
    const parts: ChatPart[] = [notice("unanswered")];
    if (suggest) parts.push(suggest);
    return { answer: { v: CHAT_ANSWER_VERSION, answered: false, parts }, cited: [], unanswered: true };
  }

  const parts: ChatPart[] = [{ kind: "text", blocks: resolved.blocks }];
  if (resolved.sources.length > 0) parts.push({ kind: "sources", sources: resolved.sources });
  parts.push(...projectCards(input.bundle, resolved.cited));
  if (resolved.sources.length === 0) parts.push(notice("uncited"));
  if (resolved.unknownAliases.length > 0) parts.push(notice("invalid_citations"));
  const numbers = uncheckedNumbers(resolved.plain, [...resolved.cited.map((c) => c.text), input.question]);
  if (numbers.length > 0) parts.push(notice("unverified_numbers", numbers.join(", ")));
  if (suggest) parts.push(suggest);

  const answer: ChatAnswer = { v: CHAT_ANSWER_VERSION, answered: true, parts };
  if (isValidAnswer(answer)) return { answer, cited: resolved.cited, unanswered: false };
  return { answer: textOnly(resolved.plain), cited: resolved.cited, unanswered: false };
}

/** 검사에 실패했을 때의 답. 인용 칩 없이 글자만 보인다 */
export function textOnly(plain: string): ChatAnswer {
  const blocks = plain
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== "")
    .map<AnswerInline[]>((v) => [{ t: "text", v }]);
  return { v: CHAT_ANSWER_VERSION, answered: true, parts: [{ kind: "text", blocks }, notice("fallback")] };
}

const nonEmpty = (s: unknown) => typeof s === "string" && s.trim() !== "";

/** 부품 목록 검사. 글 부품이 하나 있고, 칩이 모두 출처를 가리키고, 카드의 필드가 채워져 있어야 한다 */
export function isValidAnswer(answer: ChatAnswer): boolean {
  const texts = answer.parts.filter((p) => p.kind === "text");
  if (answer.answered && texts.length !== 1) return false;
  const sourceNumbers = new Set(
    answer.parts.flatMap((p) => (p.kind === "sources" ? p.sources.map((s) => s.n) : [])),
  );
  return answer.parts.every((part) => {
    switch (part.kind) {
      case "text":
        return part.blocks.length > 0 && part.blocks.every((b) => b.every((i) => i.t === "text" || sourceNumbers.has(i.n)));
      case "sources":
        // url 은 비어도 된다. 원본 위치(origin)가 없는 문단이다. 출처 패널은 링크 없이 문단만 보인다
        return part.sources.every((s) => nonEmpty(s.title) && typeof s.url === "string" && nonEmpty(s.pid));
      case "projectCard":
        return nonEmpty(part.title) && part.url.startsWith("/projects/");
      case "reportCard":
        return part.items.length === 4 && part.items.every((i) => nonEmpty(i.label) && nonEmpty(i.text));
      case "notice":
        return nonEmpty(part.text);
      case "suggestions":
        return part.items.length > 0 && part.items.every((i) => nonEmpty(i.question));
    }
  });
}
