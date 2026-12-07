/**
 * 본문의 ```mermaid 코드 블록을 브라우저에서 그릴 그림 자리로 바꾼다.
 *
 * rehype-pretty-code 보다 먼저 돌아야 한다. 그 뒤에는 코드 블록이 구문 강조된 span 으로 쪼개져 원문을 되찾기 어렵다.
 * 결과는 `<pre data-mermaid>원문</pre>` 이다. mdx-components 의 `pre` 가 이 표시를 보고 클라이언트 컴포넌트로 바꾼다.
 * 원문을 그대로 두므로 JS 가 없거나 그리기에 실패해도 코드 블록으로 읽힌다.
 */

import type { HastNode } from "./paragraphs";

function hasMermaidClass(node: HastNode): boolean {
  const cls = node.properties?.className;
  return Array.isArray(cls) && cls.includes("language-mermaid");
}

function textOf(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

function mermaidSource(pre: HastNode): string | null {
  if (pre.type !== "element" || pre.tagName !== "pre") return null;
  const code = pre.children?.find((c) => c.type === "element" && c.tagName === "code");
  if (!code || !hasMermaidClass(code)) return null;
  return textOf(code).replace(/\n$/, "");
}

function walk(node: HastNode) {
  const children = node.children;
  if (!children) return;
  for (let i = 0; i < children.length; i++) {
    const source = mermaidSource(children[i]);
    if (source === null) {
      walk(children[i]);
      continue;
    }
    children[i] = {
      type: "element",
      tagName: "pre",
      properties: { dataMermaid: "" },
      children: [{ type: "text", value: source }],
    };
  }
}

export function rehypeMermaid() {
  return (tree: HastNode) => walk(tree);
}
