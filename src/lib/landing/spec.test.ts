import { describe, expect, it } from "vitest";
import { bragHref, composeScene, resolveScenes, visibleBrags, withComposedScene, type Brag, type SceneArt, type SceneComposition, type SceneRegistry, type SceneSpec } from "./spec";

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

const proj = (slug: string, extra: object = {}) => ({ slug, title: `${slug} 제목`, summary: `${slug} 요약`, ...extra });
const comp = (): SceneComposition => ({ colors: ["#ff0000", "#00ff00"], Art: Plain });

describe("composeScene", () => {
  it("이름은 프로젝트 제목이고 글자는 프로젝트의 scene 에서 온다", () => {
    const scene = { host: "기관", period: "기간", paragraphs: ["문단"], brags: [{ id: "b", tag: "t", title: "q", body: "b" }] };
    const out = composeScene(proj("a", { scene }), comp());
    expect(out).toMatchObject({ slug: "a", name: "a 제목", host: "기관", period: "기간", paragraphs: ["문단"] });
    expect(out.brags).toEqual(scene.brags);
  });
  it("그림과 색은 구성에서 온다", () => {
    const c = comp();
    const out = composeScene(proj("a"), c);
    expect(out.Art).toBe(c.Art);
    expect(out.colors).toBe(c.colors);
  });
  it("scene 이 없으면 요약 한 문단이고 카드는 없다", () => {
    const out = composeScene(proj("a"), comp());
    expect(out.paragraphs).toEqual(["a 요약"]);
    expect(out.brags).toEqual([]);
    expect(out.host).toBeUndefined();
  });
});

describe("resolveScenes", () => {
  const registry: SceneRegistry = { a: comp(), b: comp(), c: comp() };
  it("프로젝트의 순서를 지킨다. 장면 쪽은 순서를 정하지 않는다", () => {
    const result = resolveScenes([proj("c"), proj("a")], registry, () => spec("x"));
    expect(result.map((x) => x.spec.slug)).toEqual(["c", "a"]);
  });
  it("구성이 없는 프로젝트는 기본 장면으로 나온다. 조용히 사라지지 않는다", () => {
    const result = resolveScenes([proj("a"), proj("nope")], registry, (p) => spec(`기본-${p.slug}`));
    expect(result.map((x) => x.project.slug)).toEqual(["a", "nope"]);
    expect(result[1].spec.slug).toBe("기본-nope");
    expect(result[0].spec.slug).toBe("a");
  });
  it("상속 속성 이름(constructor)을 구성으로 오인하지 않는다. withComposedScene 과 같은 판정이다", () => {
    const result = resolveScenes([proj("constructor")], registry, (p) => spec(`기본-${p.slug}`));
    expect(result[0].spec.slug).toBe("기본-constructor");
  });
  it("그림 부품 하나만 바꿔도 나머지는 그대로다", () => {
    const Other: SceneArt = ({ progress }) => (progress > 2 ? null : null);
    const swapped: SceneRegistry = { ...registry, b: { ...registry.b, Art: Other } };
    expect(swapped.b.Art).toBe(Other);
    expect(swapped.c).toBe(registry.c);
    expect({ ...swapped.b, Art: Plain }).toEqual(registry.b);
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

describe("withComposedScene", () => {
  const registry: SceneRegistry = { a: { colors: ["#ff0000", "#00ff00"], Art: Plain } };
  const copy = { paragraphs: ["미리 써 둔 장면 문구"], brags: [] };
  it("구성이 있는 프로젝트는 문구를 그대로 넘긴다", () => {
    const project = { slug: "a", title: "A", scene: copy };
    expect(withComposedScene(project, registry)).toBe(project);
  });
  it("구성이 없는 프로젝트는 문구를 뺀다. 키 자체가 없어야 페이지 데이터에 실리지 않는다", () => {
    const result = withComposedScene({ slug: "nope", title: "N", scene: copy }, registry);
    expect(Object.hasOwn(result, "scene")).toBe(false);
    expect(result).toEqual({ slug: "nope", title: "N" });
  });
  it("원래 객체는 바꾸지 않는다", () => {
    const project = { slug: "nope", scene: copy };
    withComposedScene(project, registry);
    expect(project.scene).toBe(copy);
  });
  it("Object 의 상속 속성 이름(constructor 등)을 구성으로 오인하지 않는다", () => {
    expect(Object.hasOwn(withComposedScene({ slug: "constructor", scene: copy }, registry), "scene")).toBe(false);
  });
});
