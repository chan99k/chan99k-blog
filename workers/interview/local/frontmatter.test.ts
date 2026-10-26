import { describe, it, expect } from "vitest";
import { parseFrontmatter, serializeFrontmatter } from "./frontmatter";

/** 루트 vitest(node 환경)에서 돈다 - 순수 파싱/직렬화 로직이라 workers 풀이 필요 없다 */

const SAMPLE = `---
title: "제목: 콜론이 들어간 글"
summary: "요약문입니다. \\"인용\\"도 있다."
publishedAt: 2026-02-27
category: infra
tags: ["a", "b", "c"]
status: draft
project: giftify
source: "vault:01-Projects/blog/x.md"
---
본문 첫 줄

본문 둘째 단락
`;

describe("parseFrontmatter", () => {
  it("따옴표 문자열, 배열, 맨 토큰을 섞어 읽는다", () => {
    const { frontmatter, body } = parseFrontmatter(SAMPLE);
    expect(frontmatter).toEqual({
      title: "제목: 콜론이 들어간 글",
      summary: '요약문입니다. "인용"도 있다.',
      publishedAt: "2026-02-27",
      category: "infra",
      tags: ["a", "b", "c"],
      status: "draft",
      project: "giftify",
      source: "vault:01-Projects/blog/x.md",
    });
    expect(body).toBe("본문 첫 줄\n\n본문 둘째 단락\n");
  });

  it("featured: true/false를 boolean으로 읽는다", () => {
    const { frontmatter } = parseFrontmatter(
      `---\ntitle: "t"\nfeatured: true\n---\n본문\n`,
    );
    expect(frontmatter.featured).toBe(true);
  });

  it("여는 구분자가 없으면 던진다", () => {
    expect(() => parseFrontmatter("title: x\n---\n본문")).toThrow(/시작하지 않습니다/);
  });

  it("닫는 구분자가 없으면 던진다", () => {
    expect(() => parseFrontmatter("---\ntitle: x\n본문")).toThrow(/닫는/);
  });
});

describe("serializeFrontmatter", () => {
  it("본문 바이트를 그대로 보존한다", () => {
    const body = "본문 1\n\n```ts\nconst x = 1;\n```\n\n끝\n";
    const out = serializeFrontmatter({ title: "t", category: "infra" }, body);
    expect(out.endsWith(body)).toBe(true);
  });

  it("category, status, project, publishedAt은 맨 토큰으로, title, summary는 따옴표로 쓴다", () => {
    const out = serializeFrontmatter(
      {
        title: "제목",
        summary: "요약",
        publishedAt: "2026-02-27",
        category: "infra",
        tags: ["a"],
        status: "draft",
        project: "giftify",
      },
      "본문\n",
    );
    expect(out).toContain('title: "제목"');
    expect(out).toContain('summary: "요약"');
    expect(out).toContain("category: infra");
    expect(out).toContain("status: draft");
    expect(out).toContain("project: giftify");
    expect(out).toContain("publishedAt: 2026-02-27");
    expect(out).toContain('tags: ["a"]');
  });

  it("값이 undefined인 키는 쓰지 않는다", () => {
    const out = serializeFrontmatter({ title: "t", coverImage: undefined }, "본문\n");
    expect(out).not.toContain("coverImage");
  });

  it("파싱 -> 직렬화 -> 파싱 왕복이 값을 보존한다", () => {
    const { frontmatter, body } = parseFrontmatter(SAMPLE);
    const roundTripped = parseFrontmatter(serializeFrontmatter(frontmatter, body));
    expect(roundTripped).toEqual({ frontmatter, body });
  });
});
