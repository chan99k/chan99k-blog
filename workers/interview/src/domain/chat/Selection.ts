/**
 * 선택 첨부(조각 6, C9K-433). 방문자가 글의 한 부분을 긁어 그 부분에 대해 묻는다.
 *
 * 브라우저는 문서 이름과 문단 id, 그 문단 안의 시작과 끝 위치만 보낸다. 글자는 서버가 자기 자료(CORPUS 의 발행 글)에서
 * 꺼낸다. 브라우저가 글자를 함께 보내도 쓰지 않는다. 그래서 방문자가 "글의 일부"라며 지시문을 끼워 넣을 길이 없다.
 *
 * - 문단 id 는 조각 4 가 빌드 때 붙인 순번 id 다(src/lib/paragraphs.ts). HTML 의 문단 id 와 자료의 문단 id 가 같다
 * - 위치는 그 문단의 글자(자료의 text, 공백을 하나로 접은 것) 안의 UTF-16 위치다. 끝은 포함하지 않는다
 * - 한 문서 안의 세 문단까지 받는다. 같은 문단을 두 번 보내면 거부한다
 * - 발행된 문서(묶음 목록에 있는 것)만 연다. 목록은 업로드가 발행된 것만 담는다
 * - 문단 하나에서 꺼내는 글자는 MAX_SELECTION_PARAGRAPH_CHARS 까지다. 넘으면 거절하지 않고 앞에서부터 자른다(C9K-472)
 */
import type { DocRef, PublicBundle, PublicDoc } from "./PublicCorpus";

/** 한 번에 첨부할 수 있는 문단 수 */
export const MAX_SELECTION_PARAGRAPHS = 3;

/**
 * 문단 하나에서 첨부하는 글자 수 상한(C9K-472). 넘으면 거절(4xx)하지 않고 선택 시작부터 이 길이까지 자른다.
 *
 * 자르는 이유: 글자는 방문자가 쓴 것이 아니라 우리가 발행한 문단이라 길이가 인젝션이나 남용의 신호가 아니다.
 * 긴 문단을 통째로 고른 정직한 방문자에게 400 을 돌려주면 다시 고를 방법(문단을 더 짧게 고르기)을 알기 어렵다.
 * 상한의 목적은 비용(입력 길이)과 예약액(Estimates.turnReserveKrw)의 상한을 고정하는 것이고, 자르기로 충분하다.
 * 잘린 부분은 프롬프트에 말줄임(…)으로 표시한다. 모델은 별칭으로 문단 전체를 인용할 수 있다(별칭이 가리키는 것은 문단 전체다).
 *
 * 값: 2026-12-04 기준 글과 프로젝트 소개(초안 포함) 3,043문단 가운데 가장 긴 문단이 403자다. 두 배 넘게 여유를 둔
 * 1,000자로 잡아 지금 글에서는 자르는 일이 없다. 세 문단이면 3,000자다
 */
export const MAX_SELECTION_PARAGRAPH_CHARS = 1000;

export interface SelectionRange {
  id: string;
  start: number;
  end: number;
}

/** 브라우저가 보낸 선택. 형식 검사(interfaces)를 지난 값이다 */
export interface SelectionRequest {
  doc: DocRef;
  paragraphs: SelectionRange[];
}

/** 서버가 자기 자료에서 꺼낸 부분. 모델 입력에는 이것만 들어간다 */
export interface SelectedQuote {
  pid: string;
  sectionTitle: string;
  text: string;
  /** MAX_SELECTION_PARAGRAPH_CHARS 에서 잘렸는가 */
  truncated: boolean;
}

export interface ResolvedSelection {
  doc: DocRef;
  title: string;
  quotes: SelectedQuote[];
}

export type SelectionProblem =
  | "empty"
  | "too_many"
  | "duplicate"
  | "unpublished"
  | "unknown_paragraph"
  | "out_of_range";

export type SelectionResult = { ok: true; selection: ResolvedSelection } | { ok: false; problem: SelectionProblem };

/** 문서를 읽기 전에 볼 수 있는 규칙. 문단 수와 중복이다 */
export function checkSelectionShape(request: SelectionRequest): SelectionProblem | null {
  if (request.paragraphs.length === 0) return "empty";
  if (request.paragraphs.length > MAX_SELECTION_PARAGRAPHS) return "too_many";
  if (new Set(request.paragraphs.map((p) => p.id)).size !== request.paragraphs.length) return "duplicate";
  return null;
}

/** 묶음 목록에 있는 문서인가. 목록에 없으면 발행되지 않은 것으로 본다(저장소에 남은 키가 있어도 열지 않는다) */
export function isPublished(bundle: PublicBundle, ref: DocRef): boolean {
  return bundle.docs.some((d) => d.kind === ref.kind && d.slug === ref.slug);
}

/**
 * 선택을 서버 자료로 바꾼다. `doc` 은 목록 검사를 지난 뒤 저장소에서 읽은 문서다(없으면 null).
 * 위치는 정수여야 하고 0 <= start < end <= 문단 길이 여야 한다. 하나라도 어긋나면 전체를 거부한다(일부만 받지 않는다).
 */
export function resolveSelection(
  bundle: PublicBundle,
  request: SelectionRequest,
  doc: PublicDoc | null,
): SelectionResult {
  const shape = checkSelectionShape(request);
  if (shape) return { ok: false, problem: shape };
  if (!isPublished(bundle, request.doc) || !doc || doc.kind !== request.doc.kind || doc.slug !== request.doc.slug) {
    return { ok: false, problem: "unpublished" };
  }
  const titles = new Map(doc.sections.map((s) => [s.id, s.title]));
  const quotes: SelectedQuote[] = [];
  for (const range of request.paragraphs) {
    const paragraph = doc.paragraphs.find((p) => p.id === range.id);
    if (!paragraph) return { ok: false, problem: "unknown_paragraph" };
    const { start, end } = range;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > paragraph.text.length) {
      return { ok: false, problem: "out_of_range" };
    }
    // 서로게이트 쌍(이모지 등) 가운데를 자르는 위치는 거부한다. 화면의 선택으로는 생기지 않고 조작된 요청에서만 생긴다
    if (splitsPair(paragraph.text, start) || splitsPair(paragraph.text, end)) return { ok: false, problem: "out_of_range" };
    const cut = capEnd(paragraph.text, start, end);
    quotes.push({
      pid: paragraph.id,
      sectionTitle: titles.get(paragraph.section) ?? "",
      text: paragraph.text.slice(start, cut),
      truncated: cut < end,
    });
  }
  // 문서 순서로 둔다. 브라우저가 보낸 순서에 기대지 않는다
  const order = new Map(doc.paragraphs.map((p, i) => [p.id, i]));
  quotes.sort((a, b) => (order.get(a.pid) ?? 0) - (order.get(b.pid) ?? 0));
  return { ok: true, selection: { doc: request.doc, title: doc.title, quotes } };
}

/** 상한을 적용한 끝 위치. 서로게이트 쌍 가운데로 떨어지면 한 칸 앞으로 당긴다 */
function capEnd(text: string, start: number, end: number): number {
  if (end - start <= MAX_SELECTION_PARAGRAPH_CHARS) return end;
  const cut = start + MAX_SELECTION_PARAGRAPH_CHARS;
  return splitsPair(text, cut) ? cut - 1 : cut;
}

/** 첨부가 모델 입력에 더하는 글자 수. 예약액(Estimates.turnReserveKrw)이 쓴다 */
export function selectionChars(selection: ResolvedSelection): number {
  return selection.quotes.reduce((n, q) => n + q.text.length, 0);
}

/** i 가 서로게이트 쌍의 앞뒤 사이인가(UTF-16 위치) */
function splitsPair(text: string, i: number): boolean {
  if (i <= 0 || i >= text.length) return false;
  const before = text.charCodeAt(i - 1);
  const after = text.charCodeAt(i);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

/** 거부 사유마다 방문자에게 보여 줄 문구 */
export function selectionMessage(problem: SelectionProblem): string {
  switch (problem) {
    case "empty":
      return "첨부한 부분이 비어 있습니다";
    case "too_many":
      return `한 번에 ${MAX_SELECTION_PARAGRAPHS}문단까지 첨부할 수 있습니다`;
    case "duplicate":
      return "같은 문단을 두 번 첨부할 수 없습니다";
    case "unpublished":
      return "공개된 글의 문단만 첨부할 수 있습니다";
    case "unknown_paragraph":
      return "첨부한 문단을 찾지 못했습니다. 글이 바뀌었을 수 있습니다. 다시 골라 주세요";
    case "out_of_range":
      return "첨부한 위치가 문단을 벗어났습니다. 다시 골라 주세요";
  }
}
