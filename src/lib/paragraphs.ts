/**
 * 글과 프로젝트 소개의 문단에 순번 id 를 붙인다(C9K-399 결정 4, C9K-406 결정 1).
 *
 * 문단 id 는 `p-<섹션 id>-<섹션 안의 순번>` 이다. 섹션은 문단 앞에 있는 가장 가까운 제목이고,
 * 섹션 id 는 rehype-slug 가 제목에 붙인 id 와 같다. 첫 제목 앞의 문단은 섹션이 없어 `p-<순번>` 이다.
 * 같은 값이 HTML 의 문단 id 와 FAQ 출처가 쓰는 id 가 된다. 별도 대응표는 없다.
 *
 * 순번 방식이라서 글을 고치면 id 가 이렇게 바뀐다(C9K-406 결정 1, 2).
 * - 같은 섹션 안에서 문단을 끼워 넣거나 지우면 그 뒤 문단들의 순번이 밀린다
 * - 제목을 고치면 그 섹션 문단 전부의 id 가 바뀐다. 다른 섹션은 그대로다
 * - 문단 글자만 고치면 id 는 그대로다. 그래서 오래 남는 기록은 인용할 때 글자를 함께 저장한다
 * UUID 대응표는 저작 어드민이 생긴 뒤로 미뤘다.
 *
 * 문단으로 세는 것은 `p` 와, 안에 `p` 가 없는 목록 항목(`li`)이다. 표, 코드 블록, 제목은 세지 않는다.
 * 목록 항목은 "내가 한 일" 같은 소개 글이 문단 대신 목록으로 쓰이기 때문에 넣었다.
 */

/** hast 의 구조만 쓴다. 타입 패키지에 기대지 않으려고 필요한 모양만 적었다 */
export interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export interface DocSection {
  /** 제목에 붙은 id. 첫 제목 앞의 문단들은 빈 문자열이다 */
  id: string;
  title: string;
}

export interface DocParagraph {
  id: string;
  /** 속한 섹션의 id (DocSection.id) */
  section: string;
  text: string;
}

export interface ParagraphIndex {
  sections: DocSection[];
  paragraphs: DocParagraph[];
}

const HEADING = /^h[1-6]$/;
const SKIP_TEXT = new Set(["mdxjsEsm", "mdxFlowExpression", "mdxTextExpression", "comment"]);

/** 노드 아래의 글자. `skipTags` 안쪽은 건너뛴다(목록 항목의 중첩 목록처럼) */
export function textOf(node: HastNode, skipTags: ReadonlySet<string> = new Set()): string {
  if (node.type === "text") return node.value ?? "";
  if (SKIP_TEXT.has(node.type)) return "";
  if (node.type === "element" && node.tagName && skipTags.has(node.tagName)) return "";
  return (node.children ?? []).map((child) => textOf(child, skipTags)).join("");
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();
const NESTED_LISTS: ReadonlySet<string> = new Set(["ul", "ol"]);

const isElement = (node: HastNode, ...tags: string[]) =>
  node.type === "element" && node.tagName !== undefined && tags.includes(node.tagName);

/**
 * 트리를 문서 순서대로 돌며 문단에 id 를 심고, 섹션과 문단의 목록을 돌려준다.
 * 트리를 바꾼다(문단 요소의 properties.id).
 */
export function numberParagraphs(tree: HastNode): ParagraphIndex {
  const sections: DocSection[] = [];
  const paragraphs: DocParagraph[] = [];
  let current: DocSection = { id: "", title: "" };
  let counter = 0;
  const headingIds = new Set<string>();

  const add = (node: HastNode, text: string) => {
    if (text.length === 0) return;
    counter += 1;
    const id = current.id === "" ? `p-${counter}` : `p-${current.id}-${counter}`;
    node.properties = { ...node.properties, id };
    paragraphs.push({ id, section: current.id, text });
  };

  const visit = (node: HastNode) => {
    if (isElement(node, "pre")) return;

    if (node.type === "element" && node.tagName && HEADING.test(node.tagName)) {
      const id = typeof node.properties?.id === "string" ? node.properties.id : "";
      current = { id: id || `section-${sections.length + 1}`, title: squash(textOf(node)) };
      headingIds.add(current.id);
      sections.push(current);
      counter = 0;
      return;
    }

    if (isElement(node, "p")) {
      add(node, squash(textOf(node)));
      return;
    }

    if (isElement(node, "li")) {
      const children = node.children ?? [];
      // 느슨한 목록(항목 안에 p 가 있는 것)은 p 가 문단이다. 항목 자체는 세지 않는다
      if (!children.some((child) => isElement(child, "p"))) {
        add(node, squash(textOf(node, NESTED_LISTS)));
      }
      children.forEach(visit);
      return;
    }

    (node.children ?? []).forEach(visit);
  };

  visit(tree);

  // 문단 id 가 제목 id 와 겹치면 HTML 의 id 가 중복된다. 조용히 두지 않고 빌드를 멈춘다
  for (const paragraph of paragraphs) {
    if (headingIds.has(paragraph.id)) {
      throw new Error(`문단 id '${paragraph.id}' 가 같은 문서의 제목 id 와 겹칩니다. 제목을 고쳐 주세요.`);
    }
  }

  return { sections, paragraphs };
}

// ─────────────────────────────────────────────────────────────
// velite 연결
// ─────────────────────────────────────────────────────────────

/**
 * 문서 하나를 컴파일하는 동안 rehype 플러그인이 만든 문단 목록. velite 의 mdx 필드는 컴파일된 코드
 * 문자열만 돌려주므로, 같은 파일의 다른 필드(velite.config.ts 의 객체 변환)가 이 표에서 꺼내 간다.
 * 키는 컴파일에 넘긴 파일 경로다.
 */
const byPath = new Map<string, ParagraphIndex>();

/** rehype-slug 뒤에 둔다. 제목에 id 가 있어야 섹션 id 를 쓸 수 있다 */
export function rehypeParagraphIds() {
  return (tree: HastNode, file: { path?: string }) => {
    const index = numberParagraphs(tree);
    if (file.path) byPath.set(file.path, index);
  };
}

export function takeParagraphIndex(path: string | undefined): ParagraphIndex {
  const found = path ? byPath.get(path) : undefined;
  return found ?? { sections: [], paragraphs: [] };
}
