import { describe, expect, it } from "vitest";
import { featuredFirst, highlightPosts } from "./landing";
import { INTRO, MOTTO, POSTS_SECTION } from "./profile";

const item = (slug: string, featured = false) => ({ slug, featured });

describe("featuredFirst", () => {
  it("featured 를 앞에 두고 나머지 순서는 지킨다", () => {
    const result = featuredFirst([item("a"), item("b", true), item("c"), item("d", true)]);
    expect(result.map((x) => x.slug)).toEqual(["b", "d", "a", "c"]);
  });
});

describe("highlightPosts", () => {
  it("발행된 글이 없으면 빈 배열이다. 첫 화면은 빈 목록을 그리지 않는다", () => {
    expect(highlightPosts([])).toEqual([]);
  });

  it("featured 글이 있으면 그것만 고른다", () => {
    const result = highlightPosts([item("a"), item("b", true), item("c")]);
    expect(result.map((x) => x.slug)).toEqual(["b"]);
  });

  it("featured 가 없으면 받은 순서대로 상한까지 고른다", () => {
    const posts = Array.from({ length: 10 }, (_, i) => item(`p${i}`));
    expect(highlightPosts(posts, 3).map((x) => x.slug)).toEqual(["p0", "p1", "p2"]);
  });
});

describe("첫 화면의 문구", () => {
  it("화면에 나가는 문구에 placeholder 가 없다", () => {
    const shown = [
      ...MOTTO.flat().map((piece) => piece.text),
      ...INTRO,
      POSTS_SECTION.title,
      POSTS_SECTION.lead,
    ];
    for (const text of shown) {
      expect(text.trim().length, JSON.stringify(text)).toBeGreaterThan(0);
      expect(/placeholder|작성될 예정|TODO|lorem/i.test(text), text).toBe(false);
    }
  });

  it("표어는 두 줄이다", () => {
    expect(MOTTO.map((line) => line.map((piece) => piece.text).join(""))).toEqual([
      "망상에서상상으로,",
      "상상에서현상으로",
    ]);
  });
});
