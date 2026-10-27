/**
 * 면접관 답변 텍스트를 화면용 블록으로 쪼갠다.
 *
 * 모델은 페르소나 프롬프트(SOUL.md)의 문체를 따라 **굵게**, 목록, `코드` 를 섞어 쓴다.
 * 그 작은 부분집합만 알아보고, 나머지(표, 링크, HTML)는 글자 그대로 둔다. HTML 을
 * 만들지 않고 블록 구조만 돌려주므로, 화면은 React 요소로만 그려 주입 위험이 없다.
 * 스트리밍 도중의 닫히지 않은 ** 는 닫히는 순간까지 글자로 보인다.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong"; children: Inline[] };

export type Block =
  | { kind: "paragraph"; lines: Inline[][] }
  | { kind: "heading"; inlines: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: Inline[][] };

const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
// 번호는 세 자리까지만 — "2026. 03. 11" 같은 날짜 줄을 목록으로 오인하지 않게 한다
const ORDERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;

// 1번 그룹 = 굵게, 2번 그룹 = 코드. 굵게는 가장 가까운 ** 에서 닫히므로(.+?) 그 안에는
// ** 가 다시 나올 수 없다 — 같은 패턴으로 재귀해도 굵게 안에서는 코드만 걸린다
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`/g;

function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let rest = 0;
  for (const match of src.matchAll(INLINE)) {
    if (match.index > rest) out.push({ kind: "text", text: src.slice(rest, match.index) });
    const [, strong, code] = match;
    if (strong !== undefined) out.push({ kind: "strong", children: parseInline(strong) });
    else out.push({ kind: "code", text: code });
    rest = match.index + match[0].length;
  }
  if (rest < src.length) out.push({ kind: "text", text: src.slice(rest) });
  return out;
}

export function parseAssistantText(src: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: Inline[][] | null = null;
  let list: Extract<Block, { kind: "list" }> | null = null;

  for (const line of src.split(/\r?\n/)) {
    if (line.trim() === "") {
      paragraph = null;
      list = null;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      paragraph = null;
      list = null;
      blocks.push({ kind: "heading", inlines: parseInline(heading[1]) });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    const itemText = bullet?.[1] ?? ordered?.[2];
    if (itemText !== undefined) {
      const isOrdered = ordered !== null;
      if (!list || list.ordered !== isOrdered) {
        paragraph = null;
        list = { kind: "list", ordered: isOrdered, start: ordered ? Number(ordered[1]) : 1, items: [] };
        blocks.push(list);
      }
      list.items.push(parseInline(itemText));
      continue;
    }

    list = null;
    if (!paragraph) {
      paragraph = [];
      blocks.push({ kind: "paragraph", lines: paragraph });
    }
    paragraph.push(parseInline(line));
  }

  return blocks;
}
