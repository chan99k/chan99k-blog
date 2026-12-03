import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { projects } from "../../../../.velite";
import { SCENES_SOURCE, composedSceneSlugs } from "../../../../scripts/scene-leak.mjs";
import { SCENES } from "./index";

/**
 * 장면의 글자는 프로젝트 파일(content/projects)의 scene 이 갖고, 코드(SCENES)에는 그림과 색만 있다(C9K-435).
 * 서버는 draft 이거나 랜딩에서 숨긴 프로젝트의 문구를 장면에 넘기지 않는다. 그래도 구성이 그런 프로젝트를
 * 가리키면 소유자가 의도하지 않은 장면이 켜지므로, 구성의 slug 마다 프로젝트가 있고 발행돼 있고
 * 랜딩에 보이는지를 본다. frontmatter 를 문자열로 읽지 않고 velite 가 읽은 값을 본다(스키마 기본값 포함).
 */
describe("장면 구성 목록", () => {
  for (const slug of Object.keys(SCENES)) {
    const project = projects.find((p) => p.slug === slug);

    it(`${slug} 는 프로젝트 파일(content/projects/${slug}.mdx)이 있다`, () => {
      expect(project).toBeDefined();
    });
    it(`${slug} 의 프로젝트는 발행돼 있고 랜딩에 보인다`, () => {
      expect(project?.draft, "draft: true 인 프로젝트의 구성은 장면을 켠다").toBe(false);
      expect(project?.showOnLanding, "showOnLanding: false 인 프로젝트의 구성은 장면을 켠다").toBe(true);
    });
    it(`${slug} 의 프로젝트 파일에 장면 문구(scene)가 있다`, () => {
      expect(project?.scene?.paragraphs.length, "구성만 있고 문구가 없으면 요약 한 문단만 나온다").toBeGreaterThan(0);
    });
    it(`${slug} 의 색은 #rrggbb 두 개다`, () => {
      expect(SCENES[slug].colors).toHaveLength(2);
      for (const color of SCENES[slug].colors) expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
    });
  }

  it("velite 가 값을 제대로 읽는다(시험의 시험)", () => {
    expect(projects.find((p) => p.slug === "giftify")?.showOnLanding).toBe(true);
    expect(projects.some((p) => p.draft === true && Object.hasOwn(SCENES, p.slug))).toBe(false);
  });

  it("누출 검사(scripts/scene-leak.mjs)가 소스에서 읽은 구성 목록이 실제 SCENES 와 같다", () => {
    // 검사는 TS 를 import 할 수 없어 소스를 읽는다. 모양이 바뀌어 어긋나면 구성 없는 프로젝트의 문구 검사(C9K-447)가 틀린다
    expect(composedSceneSlugs(readFileSync(SCENES_SOURCE, "utf8")).sort()).toEqual(Object.keys(SCENES).sort());
  });
});
