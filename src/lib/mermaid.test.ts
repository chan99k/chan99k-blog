import { describe, expect, it } from "vitest";
import type { HastNode } from "./paragraphs";
import { rehypeMermaid } from "./mermaid";

function codeBlock(lang: string, text: string): HastNode {
  return {
    type: "element",
    tagName: "pre",
    children: [
      {
        type: "element",
        tagName: "code",
        properties: { className: [`language-${lang}`] },
        children: [{ type: "text", value: text }],
      },
    ],
  };
}

function run(tree: HastNode): HastNode {
  rehypeMermaid()(tree);
  return tree;
}

describe("rehypeMermaid", () => {
  it("mermaid 코드 블록을 원문을 담은 data-mermaid pre 로 바꾼다", () => {
    const tree = run({ type: "root", children: [codeBlock("mermaid", "flowchart TD\n  A --> B\n")] });

    expect(tree.children?.[0]).toEqual({
      type: "element",
      tagName: "pre",
      properties: { dataMermaid: "" },
      children: [{ type: "text", value: "flowchart TD\n  A --> B" }],
    });
  });

  it("다른 언어의 코드 블록은 그대로 둔다", () => {
    const block = codeBlock("kotlin", "val a = 1");
    const tree = run({ type: "root", children: [block] });

    expect(tree.children?.[0]).toBe(block);
  });

  it("중첩된 요소 안의 mermaid 블록도 바꾼다", () => {
    const tree = run({
      type: "root",
      children: [{ type: "element", tagName: "details", children: [codeBlock("mermaid", "graph LR")] }],
    });

    expect(tree.children?.[0].children?.[0].properties).toEqual({ dataMermaid: "" });
  });
});
