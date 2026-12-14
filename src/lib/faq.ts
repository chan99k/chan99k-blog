/**
 * FAQ(미리 쓴 답)의 형태와, 화면에서 어떤 FAQ 를 칩으로 보일지 고르는 순수 함수들(C9K-401, C9K-428).
 *
 * 이 파일은 클라이언트 번들에 들어간다. `.velite` 를 import 하지 않는다(draft 원본이 번들에 박힌다).
 * 빌드가 만든 `/faq.json` 을 받아 쓴다.
 */

import type { DocKind, Origin } from "@interview-domain/chat/PublicCorpus";
import type { SourceKind } from "@interview-domain/chat/Citation";

/** 답 본문의 조각. 글자, 또는 문장 끝의 번호 칩 */
export type AnswerInline = { t: "text"; v: string } | { t: "cite"; n: number };

/** 답이 가리키는 출처 하나. 같은 문단은 같은 번호를 쓴다(C9K-406 결정 5) */
export interface FaqSource {
  /** 답 안에서 처음 나온 순서. 1부터 */
  n: number;
  kind: DocKind;
  title: string;
  /** 원문 페이지의 그 문단으로 가는 경로. 빌드가 origin.url 을 옮겨 채운다. 출처 패널이 origin 으로 그리게 되면(조각 3) 걷는다 */
  url: string;
  /** 문단의 원본 위치(velite 가 풀어 둔 값). 더하기만 한 필드라 FAQ_PAYLOAD_VERSION 은 그대로다 */
  origin?: Origin;
  /** 인용한 문단의 id */
  pid: string;
  sectionId: string;
  sectionTitle: string;
  /** 그 문단이 속한 섹션의 문단들. 출처 패널이 이 섹션을 보여 주고 pid 를 강조한다 */
  paragraphs: { id: string; text: string }[];
}

export interface FaqEntry {
  id: string;
  question: string;
  scope: "all" | "project";
  /** scope 가 project 일 때 그 프로젝트의 slug */
  project: string | null;
  order: number;
  /** 문단들. 문단 하나는 조각들의 배열이다 */
  blocks: AnswerInline[][];
  sources: FaqSource[];
}

/**
 * `/faq.json` 의 판. 모양을 바꾸면 올린다. 배포 전에 열어 둔 탭이 새 모양을 옛 코드로 읽다 죽지 않게,
 * 받는 쪽은 판이 다르면 칩 없음으로 둔다(parseFaqPayload).
 */
export const FAQ_PAYLOAD_VERSION = 1;

export interface FaqPayload {
  v: typeof FAQ_PAYLOAD_VERSION;
  faqs: FaqEntry[];
  /** 글 slug 에서 그 글이 속한 프로젝트 slug 로. 글에 자기 프리셋이 없을 때 프로젝트 것을 쓴다 */
  postProjects: Record<string, string>;
}

export const HANDWRITTEN_LABEL = "직접 쓴 답변";

/** 모델 답(초대 채팅)의 표시. 프리셋과 같은 부품으로 그리고 이 표시만 다르다(C9K-409 결정 6) */
export const MODEL_ANSWER_LABEL = "공개된 글로 AI가 만든 답변";

/**
 * 출처 종류의 표시. 워커 Citation.ts 의 SourceKind 를 모두 덮어야 컴파일된다(종류를 더하면 여기서 막힌다).
 * 브라우저가 받는 값은 응답 JSON 이라 타입이 보장하지 않으므로, 모르는 종류는 "자료"로 보인다
 */
const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  post: "글",
  project: "프로젝트",
  faq: "미리 쓴 답",
  expression: HANDWRITTEN_LABEL,
  about: "소개",
};

export function sourceKindLabel(kind: string): string {
  // 자기 속성만 본다. "toString" 같은 상속 속성 이름이 와도 함수가 글자로 나가지 않게 한다
  return Object.hasOwn(SOURCE_KIND_LABEL, kind) ? SOURCE_KIND_LABEL[kind as SourceKind] : "자료";
}

// ─────────────────────────────────────────────────────────────
// 받은 JSON 검사
// ─────────────────────────────────────────────────────────────

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

function validInline(x: unknown): boolean {
  return isRecord(x) && ((x.t === "text" && isStr(x.v)) || (x.t === "cite" && isNum(x.n)));
}

function validSource(x: unknown): boolean {
  return (
    isRecord(x) &&
    isNum(x.n) &&
    (x.kind === "post" || x.kind === "project") &&
    isStr(x.title) &&
    isStr(x.url) &&
    isStr(x.pid) &&
    isStr(x.sectionId) &&
    isStr(x.sectionTitle) &&
    Array.isArray(x.paragraphs) &&
    x.paragraphs.every((p) => isRecord(p) && isStr(p.id) && isStr(p.text))
  );
}

function validEntry(x: unknown): x is FaqEntry {
  return (
    isRecord(x) &&
    isStr(x.id) &&
    isStr(x.question) &&
    (x.scope === "all" || x.scope === "project") &&
    (x.project === null || isStr(x.project)) &&
    isNum(x.order) &&
    Array.isArray(x.blocks) &&
    x.blocks.every((block) => Array.isArray(block) && block.every(validInline)) &&
    Array.isArray(x.sources) &&
    x.sources.every(validSource) &&
    citesResolve(x)
  );
}

/** 본문의 번호 칩이 모두 출처 목록에 있는가. 없는 출처를 가리키는 칩은 눌러도 열릴 곳이 없다 */
function citesResolve(entry: Record<string, unknown>): boolean {
  const have = new Set((entry.sources as Array<{ n: number }>).map((s) => s.n));
  return (entry.blocks as Array<Array<{ t: string; n?: number }>>).every((block) =>
    block.every((part) => part.t !== "cite" || (part.n !== undefined && have.has(part.n))),
  );
}

/**
 * 받은 `/faq.json` 을 믿지 않고 검사한다. 판이 다르거나 모양이 아니면 null(칩 없음)이고,
 * 모양이 틀린 항목은 그 항목만 건너뛴다. 가로챈 응답이나 배포 사이의 모양 변경이 화면을 죽이지 않게 한다.
 */
export function parseFaqPayload(data: unknown): FaqPayload | null {
  if (!isRecord(data) || data.v !== FAQ_PAYLOAD_VERSION || !Array.isArray(data.faqs)) return null;
  const postProjects: Record<string, string> = {};
  if (isRecord(data.postProjects)) {
    for (const [slug, project] of Object.entries(data.postProjects)) {
      if (isStr(project)) postProjects[slug] = project;
    }
  }
  return { v: FAQ_PAYLOAD_VERSION, faqs: data.faqs.filter(validEntry), postProjects };
}

// ─────────────────────────────────────────────────────────────
// 칩 고르기
// ─────────────────────────────────────────────────────────────

/** 칩 줄에 한 번에 보이는 개수 */
export const CHIP_LIMIT = 4;

export type PresetScope = { kind: "all" } | { kind: "project"; slug: string };

/**
 * 지금 보는 화면의 범위. 프로젝트 소개는 그 프로젝트, 글은 그 글의 프로젝트(없으면 전체), 나머지는 전체다.
 * 그 범위에 프리셋이 없으면 전체로 돌아간다(C9K-401 결정 3).
 */
export function scopeForPath(
  info: { kind: string; slug?: string },
  postProjects: Readonly<Record<string, string>>,
): PresetScope {
  if (info.kind === "projectDetail" && info.slug) return { kind: "project", slug: info.slug };
  if (info.kind === "blogPost" && info.slug) {
    const project = postProjects[info.slug];
    if (project) return { kind: "project", slug: project };
  }
  return { kind: "all" };
}

function inScope(entry: FaqEntry, scope: PresetScope): boolean {
  return scope.kind === "all" ? entry.scope === "all" : entry.scope === "project" && entry.project === scope.slug;
}

function byOrder(a: FaqEntry, b: FaqEntry): number {
  return a.order - b.order || a.id.localeCompare(b.id);
}

/**
 * 칩으로 내보낼 프리셋. `/faq.json` 에는 칩 노출을 켠 FAQ 만 실리므로 받은 것이 모두 후보다.
 * 이미 물은 질문은 뺀다. 범위에 남은 것이 없으면 전체 범위로 돌아간다(C9K-401 결정 12).
 */
export function choosePresets(
  faqs: readonly FaqEntry[],
  scope: PresetScope,
  asked: ReadonlySet<string> = new Set(),
  limit = CHIP_LIMIT,
): FaqEntry[] {
  const pool = faqs.filter((entry) => !asked.has(entry.id));
  const scoped = pool.filter((entry) => inScope(entry, scope)).sort(byOrder);
  if (scoped.length > 0) return scoped.slice(0, limit);
  return pool.filter((entry) => entry.scope === "all").sort(byOrder).slice(0, limit);
}

// ─────────────────────────────────────────────────────────────
// 글자 비교
// ─────────────────────────────────────────────────────────────

/** 비교용으로 다듬는다. 공백, 문장부호, 대소문자를 없앤다 */
function squeeze(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function bigrams(text: string): Map<string, number> {
  const map = new Map<string, number>();
  if (text.length === 1) map.set(text, 1);
  for (let i = 0; i < text.length - 1; i += 1) {
    const gram = text.slice(i, i + 2);
    map.set(gram, (map.get(gram) ?? 0) + 1);
  }
  return map;
}

/**
 * 입력과 질문이 얼마나 겹치는지 0~1. 글자 두 개씩 끊어 겹치는 비율(Dice)을 본다.
 * 한국어 조사가 붙어도 어근이 같으면 겹치고, 형태소를 보지 않으며 모델도 부르지 않는다(C9K-401 결정 8).
 * 입력이 질문의 일부일 때(앞부분만 쳤을 때)도 맞도록, 입력의 글자쌍이 질문에 든 비율도 함께 본다.
 */
export function overlapScore(input: string, question: string): number {
  const a = bigrams(squeeze(input));
  const b = bigrams(squeeze(question));
  const sizeA = [...a.values()].reduce((x, y) => x + y, 0);
  const sizeB = [...b.values()].reduce((x, y) => x + y, 0);
  if (sizeA === 0 || sizeB === 0) return 0;
  let shared = 0;
  for (const [gram, count] of a) shared += Math.min(count, b.get(gram) ?? 0);
  const dice = (2 * shared) / (sizeA + sizeB);
  const coverage = shared / sizeA;
  return Math.max(dice, coverage * 0.8);
}

/** 이 점수 아래는 겹친다고 보지 않는다. 낱말 하나가 우연히 닿는 정도를 거른다 */
export const MATCH_THRESHOLD = 0.4;

export const PRESET_ROW_LIMIT = 3;

/** 입력한 글자와 가까운 프리셋을 가까운 순으로 돌려준다. 입력이 두 글자보다 짧으면 비운다 */
export function matchPresets(
  query: string,
  candidates: readonly FaqEntry[],
  limit = PRESET_ROW_LIMIT,
): FaqEntry[] {
  if (squeeze(query).length < 2) return [];
  return candidates
    .map((entry) => ({ entry, score: overlapScore(query, entry.question) }))
    .filter((row) => row.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score || byOrder(a.entry, b.entry))
    .slice(0, limit)
    .map((row) => row.entry);
}
