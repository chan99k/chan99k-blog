import { describe, expect, it } from "vitest";
import { DEFAULT_LANDING_ORDER, highlightPosts, landingProjects } from "./landing";
import { INTRO, MOTTO, POSTS_SECTION } from "./profile";

const item = (slug: string, featured = false) => ({ slug, featured });

const project = (slug: string, extra: { landingOrder?: number; showOnLanding?: boolean; startDate?: string } = {}) => ({
  slug,
  startDate: "2026-01-01",
  ...extra,
});

describe("landingProjects", () => {
  it("순서 값이 작은 프로젝트가 앞에 온다", () => {
    const result = landingProjects([
      project("c", { landingOrder: 3 }),
      project("a", { landingOrder: 1 }),
      project("b", { landingOrder: 2 }),
    ]);
    expect(result.map((x) => x.slug)).toEqual(["a", "b", "c"]);
  });

  it("showOnLanding 이 false 인 프로젝트는 뺀다. 값을 바꾸는 것만으로 노출이 바뀐다", () => {
    const items = [project("a", { landingOrder: 1 }), project("b", { landingOrder: 2, showOnLanding: false })];
    expect(landingProjects(items).map((x) => x.slug)).toEqual(["a"]);
    items[1].showOnLanding = true;
    expect(landingProjects(items).map((x) => x.slug)).toEqual(["a", "b"]);
  });

  it("순서 값만 바꿔도 순서가 바뀐다", () => {
    const items = [project("a", { landingOrder: 1 }), project("b", { landingOrder: 2 })];
    expect(landingProjects(items).map((x) => x.slug)).toEqual(["a", "b"]);
    items[0].landingOrder = 9;
    expect(landingProjects(items).map((x) => x.slug)).toEqual(["b", "a"]);
  });

  it("순서 값이 없으면 뒤로 가고, 값이 같거나 없는 것끼리는 시작일이 최근인 것이 앞에 온다", () => {
    const result = landingProjects([
      project("old", { startDate: "2024-01-01" }),
      project("ordered", { landingOrder: 1 }),
      project("new", { startDate: "2026-05-01" }),
    ]);
    expect(result.map((x) => x.slug)).toEqual(["ordered", "new", "old"]);
    expect(DEFAULT_LANDING_ORDER).toBeGreaterThan(1);
  });

  it("받은 배열을 바꾸지 않는다", () => {
    const items = [project("b", { landingOrder: 2 }), project("a", { landingOrder: 1 })];
    landingProjects(items);
    expect(items.map((x) => x.slug)).toEqual(["b", "a"]);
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
