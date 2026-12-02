import { describe, expect, it } from "vitest";
import { buildLlmsTxt } from "./llms";

const base = "https://example.test";
const input = {
  siteUrl: base,
  name: "chan99k's",
  description: "백엔드 개발자의 포트폴리오",
  posts: [
    { title: "발행글", summary: "요약 하나", permalink: "/blog/pub", status: "published" },
    { title: "초안글", summary: "초안 요약", permalink: "/blog/dra", status: "draft" },
    { title: "준비중글", summary: "준비중 요약", permalink: "/blog/pre", status: "preview" },
  ],
  projects: [
    { title: "공개 프로젝트", summary: "프로젝트 요약", permalink: "/projects/a", draft: false },
    { title: "숨긴 프로젝트", summary: "숨김", permalink: "/projects/b", draft: true },
  ],
  faqs: [
    { question: "발행된 질문?", status: "published" },
    { question: "초안 질문?", status: "draft" },
  ],
};

describe("buildLlmsTxt (C9K-406 결정 11)", () => {
  const out = buildLlmsTxt(input);

  it("제목, 설명, 문서 목록을 llms.txt 모양으로 쓴다", () => {
    expect(out.startsWith("# chan99k's\n")).toBe(true);
    expect(out).toContain("> 백엔드 개발자의 포트폴리오");
    expect(out).toContain("## 프로젝트");
    expect(out).toContain("- [공개 프로젝트](https://example.test/projects/a): 프로젝트 요약");
    expect(out).toContain("- [발행글](https://example.test/blog/pub): 요약 하나");
  });

  it("발행된 것만 싣는다. draft 와 preview 는 어디에도 없다", () => {
    for (const hidden of ["초안글", "초안 요약", "준비중글", "준비중 요약", "숨긴 프로젝트", "초안 질문"]) {
      expect(out).not.toContain(hidden);
    }
    expect(out).toContain("발행된 질문?");
  });

  it("본문은 싣지 않는다(목록과 한 줄 설명만)", () => {
    expect(out.split("\n").every((line) => line.length < 400)).toBe(true);
  });

  it("글이 없으면 그 구획을 그리지 않는다", () => {
    const empty = buildLlmsTxt({ ...input, posts: [], faqs: [] });
    expect(empty).not.toContain("## 글");
    expect(empty).not.toContain("## FAQ");
  });

  it("제목의 대괄호는 이스케이프해서 링크 문법을 깨지 않는다", () => {
    const out2 = buildLlmsTxt({
      ...input,
      posts: [{ title: "[번역] 글 [2부]", summary: "요약", permalink: "/blog/x", status: "published" }],
      projects: [{ title: "A[1]", summary: "요약", permalink: "/projects/y", draft: false }],
    });
    expect(out2).toContain("- [\\[번역\\] 글 \\[2부\\]](https://example.test/blog/x): 요약");
    expect(out2).toContain("- [A\\[1\\]](https://example.test/projects/y): 요약");
  });

  it("한 줄 설명의 줄바꿈은 공백으로 접는다", () => {
    const folded = buildLlmsTxt({ ...input, posts: [{ title: "t", summary: "가\n나", permalink: "/blog/x", status: "published" }] });
    expect(folded).toContain("): 가 나");
  });
});
