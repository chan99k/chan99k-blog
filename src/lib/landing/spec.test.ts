import { describe, expect, it } from "vitest";
import { bragHref, resolveScenes, visibleBrags, type Brag, type SceneArt, type SceneRegistry, type SceneSpec } from "./spec";

const Plain: SceneArt = () => null;
const spec = (slug: string, brags: Brag[] = []): SceneSpec => ({
  slug,
  name: slug,
  colors: ["#ff0000", "#00ff00"],
  Art: Plain,
  paragraphs: [],
  brags,
});

describe("visibleBrags", () => {
  const base = { tag: "t", title: "q", body: "b" };
  it("파일이 없는 화면 녹화 카드는 내보내지 않는다", () => {
    const brags: Brag[] = [
      { id: "a", ...base, evidence: { kind: "recording", caption: "x" } },
      { id: "b", ...base, evidence: { kind: "recording", caption: "x", src: "/v.mp4" } },
      { id: "c", ...base },
      { id: "d", ...base, evidence: { kind: "flow", nodes: ["a"] } },
    ];
    expect(visibleBrags(brags).map((x) => x.id)).toEqual(["b", "c", "d"]);
  });
});

describe("bragHref", () => {
  it("발행된 글이 연결된 카드만 링크가 된다", () => {
    const published = new Set(["a-post"]);
    expect(bragHref({ postSlug: "a-post" }, published)).toBe("/blog/a-post");
    expect(bragHref({ postSlug: "draft-post" }, published)).toBeUndefined();
    expect(bragHref({}, published)).toBeUndefined();
  });
});

describe("resolveScenes", () => {
  const registry: SceneRegistry = { a: spec("a"), b: spec("b"), c: spec("c") };
  it("프로젝트의 순서를 지킨다. 장면 쪽은 순서를 정하지 않는다", () => {
    const result = resolveScenes([{ slug: "c" }, { slug: "a" }], registry, () => spec("x"));
    expect(result.map((x) => x.spec.slug)).toEqual(["c", "a"]);
  });
  it("규격이 없는 프로젝트는 기본 장면으로 나온다. 조용히 사라지지 않는다", () => {
    const result = resolveScenes([{ slug: "a" }, { slug: "nope" }], registry, (p) => spec(`기본-${p.slug}`));
    expect(result.map((x) => x.project.slug)).toEqual(["a", "nope"]);
    expect(result[1].spec.slug).toBe("기본-nope");
    expect(result[0].spec).toBe(registry.a);
  });
  it("그림 부품 하나만 바꿔도 나머지 규격은 그대로다", () => {
    const Other: SceneArt = ({ progress }) => (progress > 2 ? null : null);
    const swapped: SceneRegistry = { ...registry, b: { ...registry.b, Art: Other } };
    const [, b, c] = [swapped.a, swapped.b, swapped.c];
    expect(b.Art).toBe(Other);
    expect(c).toBe(registry.c);
    expect({ ...b, Art: Plain }).toEqual(registry.b);
  });
});

describe("SceneArt 타입", () => {
  it("진행도만 받는 컴포넌트만 대입된다", () => {
    const ok: SceneArt = ({ progress }) => (progress ? null : null);
    // @ts-expect-error 진행도 말고 다른 값을 요구하는 컴포넌트는 규격에 대입되지 않는다
    const bad: SceneArt = ({ progress, color }: { progress: number; color: string }) => (progress && color ? null : null);
    expect([ok, bad]).toHaveLength(2);
  });
});
