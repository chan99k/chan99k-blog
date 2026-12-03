import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SCENES } from "./scenes";
import { visibleBrags, withComposedScene, type Brag, type SceneCopy, type SceneRegistry } from "@/lib/landing/spec";
import { composedSlugsFromLanding } from "../../../scripts/scene-leak.mjs";
import { projects as velite } from "../../../.velite";
import GiftifyArt from "./scenes/GiftifyArt";
import LandingStory from "./LandingStory";

/**
 * 서버 렌더는 움직임을 줄인 설정과 같은 모습이다(진행도 1, 카드는 보임, 막대는 끝까지).
 * 그래서 이 결과가 곧 "움직임을 줄이는 설정에서 모든 장면의 내용이 보인다"와 "JS 가 없어도 읽힌다"의
 * 검사다. 브라우저에서의 같은 확인은 PR 본문에 적는다.
 */
const project = (slug: string, title = slug, scene?: SceneCopy) => ({
  slug,
  title,
  summary: `${title} 요약 문장`,
  techStack: ["Kotlin", "Spring"],
  permalink: `/projects/${slug}`,
  startDate: "2026-01-01",
  scene,
});
// 구성이 있는 프로젝트(SCENES 의 키)는 velite 가 읽은 프로젝트 파일의 글자로 그린다. 문구는 코드에 없다
const real = (slug: string) => {
  const found = velite.find((p) => p.slug === slug);
  if (!found) throw new Error(`content/projects/${slug}.mdx 가 없다`);
  return found;
};
const render = (
  slugs: string[],
  extra: { registry?: SceneRegistry; published?: string[]; scene?: SceneCopy } = {},
) =>
  renderToStaticMarkup(
    createElement(LandingStory, {
      // 화면(page.tsx)과 같이 withComposedScene 을 거친다. StoryProject 가 그 표식(SceneChecked)을 요구한다
      projects: slugs.map((slug) =>
        withComposedScene(slug in SCENES ? real(slug) : project(slug, slug, extra.scene), extra.registry ?? SCENES),
      ),
      publishedPostSlugs: extra.published ?? [],
      registry: extra.registry,
    }),
  );

const html = render(Object.keys(SCENES));
const text = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const rendered = text(html);

describe("펼쳐진 모습(서버 렌더, 움직임 줄임)", () => {
  for (const slug of Object.keys(SCENES)) {
    const { title, scene } = real(slug);
    const spec = { name: title, host: scene?.host, period: scene?.period, paragraphs: scene?.paragraphs ?? [], brags: scene?.brags ?? [] };
    describe(spec.name, () => {
      it("프로젝트 파일에 장면 문구가 있다", () => {
        expect(scene, `content/projects/${slug}.mdx 에 scene 이 없다`).toBeDefined();
        expect(spec.paragraphs.length).toBeGreaterThan(0);
      });

      it("이름, 기관, 기간, 설명 글이 모두 있다", () => {
        expect(rendered).toContain(`>${spec.name}</h2>`);
        if (spec.host) expect(rendered).toContain(spec.host);
        if (spec.period) expect(rendered).toContain(spec.period);
        for (const paragraph of spec.paragraphs) expect(rendered).toContain(paragraph);
      });

      it("내보낼 자랑거리의 제목, 본문, 근거가 모두 있다", () => {
        for (const brag of visibleBrags(spec.brags)) {
          expect(rendered).toContain(brag.title);
          expect(rendered).toContain(brag.body);
          if (brag.evidence?.kind === "bars") for (const row of brag.evidence.rows) expect(rendered).toContain(row.display);
          if (brag.evidence?.kind === "flow") for (const node of brag.evidence.nodes) expect(rendered).toContain(node);
        }
      });

    });
  }

  it("편지지(설명 카드)는 처음부터 보인다. 투명하거나 접힌 채로 나가지 않는다", () => {
    const letters = html.match(/class="landing-letter"[^>]*>/g) ?? [];
    expect(letters).toHaveLength(Object.keys(SCENES).length);
    for (const tag of letters) {
      expect(tag).toContain("opacity:1");
      expect(tag).toContain("scale(1)");
    }
  });

  it("어떤 자랑거리 카드도 숨김 상태로 나가지 않는다", () => {
    expect(html).not.toContain('data-shown="false"');
  });

  it("타임라인은 링크라서 JS 가 없어도 프로젝트로 건너뛴다", () => {
    for (const slug of Object.keys(SCENES)) expect(html).toContain(`href="#scene-${slug}"`);
  });

  it("장면 id 가 앵커와 맞는다", () => {
    for (const slug of Object.keys(SCENES)) expect(html).toContain(`id="scene-${slug}"`);
  });
});

describe("순서와 노출은 프로젝트 목록이 정한다", () => {
  it("받은 순서대로 그리고, 목록에 없는 프로젝트는 그리지 않는다", () => {
    const out = render(["washfit", "giftify"]);
    expect(out.indexOf('id="scene-washfit"')).toBeLessThan(out.indexOf('id="scene-giftify"'));
    expect(out).not.toContain('id="scene-startup"');
  });

  it("프로젝트가 없으면 아무것도 그리지 않는다", () => {
    expect(render([])).toBe("");
  });
});

describe("장면 구성 표식(data-scene-composed, C9K-455)", () => {
  it("구성으로 그린 장면에만 붙고, 누출 검사가 읽으면 SCENES 의 키와 같다", () => {
    // scripts/scene-leak.mjs 는 out/index.html 에서 이 표식을 읽어 문구가 공개된 프로젝트를 안다
    const out = render([...Object.keys(SCENES), "no-spec-yet"]);
    expect(composedSlugsFromLanding(out).sort()).toEqual(Object.keys(SCENES).sort());
  });

  it("구성이 없는 장면에는 문구를 넘겨도 표식이 없다. 표식은 문구가 아니라 구성 목록을 따른다", () => {
    const out = renderToStaticMarkup(
      createElement(LandingStory, {
        // withComposedScene 을 건너뛴 잘못된 호출을 흉내 낸다. 검사가 이 문구를 숨긴 것으로 봐야 잡을 수 있다
        projects: [project("no-spec-yet", "no-spec-yet", { paragraphs: ["미리 써 둔 문구"], brags: [] }) as never],
        publishedPostSlugs: [],
      }),
    );
    expect(out).toContain('data-scene-id="no-spec-yet"');
    expect(composedSlugsFromLanding(out)).toEqual([]);
  });
});

describe("StoryProject 타입", () => {
  it("withComposedScene 을 거치지 않은 프로젝트는 대입되지 않는다", () => {
    // @ts-expect-error 문구를 거르는 단계(withComposedScene)를 건너뛴 값은 장면에 넘길 수 없다
    const skipped: Parameters<typeof LandingStory>[0]["projects"] = [project("a")];
    expect(skipped).toHaveLength(1);
  });
});

describe("장면 규격이 없는 프로젝트", () => {
  it("프로젝트 파일의 제목, 요약, 소개 링크로 기본 장면이 나온다", () => {
    const out = text(render(["no-spec-yet"]));
    expect(out).toContain('id="scene-no-spec-yet"');
    expect(out).toContain(">no-spec-yet</h2>");
    expect(out).toContain("no-spec-yet 요약 문장");
    expect(out).toContain('href="/projects/no-spec-yet"');
    expect(out).toContain('href="#scene-no-spec-yet"');
  });
});

describe("화면 녹화 근거", () => {
  const registry: SceneRegistry = { fixture: { colors: ["#ff0000", "#00ff00"], Art: GiftifyArt } };
  const rec = (src?: string): SceneCopy => ({
    paragraphs: ["문단"],
    brags: [{ id: "r", tag: "화면", title: "녹화 카드 제목", body: "녹화 카드 본문", evidence: { kind: "recording", caption: "녹화 설명", src } }],
  });

  it("파일이 없으면 카드를 내보내지 않는다", () => {
    const out = render(["fixture"], { registry, scene: rec() });
    expect(out).not.toContain("녹화 카드 제목");
    expect(out).not.toContain("<video");
  });

  it("파일이 있으면 카드와 video 를 내보낸다", () => {
    const out = render(["fixture"], { registry, scene: rec("/rec.mp4") });
    expect(out).toContain("녹화 카드 제목");
    expect(out).toContain('src="/rec.mp4"');
    expect(out).toContain("녹화 설명");
  });
});

describe("글이 연결된 카드", () => {
  const brag = (postSlug?: string): Brag => ({ id: "b", tag: "태그", title: "제목입니다", body: "본문입니다", postSlug });
  const registry: SceneRegistry = { fixture: { colors: ["#ff0000", "#00ff00"], Art: GiftifyArt } };
  const withBrag = (b: Brag): SceneCopy => ({ paragraphs: ["문단"], brags: [b] });

  it("발행된 글이 연결되면 카드 전체가 그 글로 가는 링크다", () => {
    const out = render(["fixture"], { registry, scene: withBrag(brag("a-post")), published: ["a-post"] });
    const card = out.match(/<a [^>]*data-brag-card[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(card).toContain('href="/blog/a-post"');
    expect(card).toContain("data-linked");
    expect(card).toContain("제목입니다");
    expect(card).toContain("본문입니다");
  });

  it("글이 발행되지 않았으면 눌리지 않는 카드다", () => {
    const out = render(["fixture"], { registry, scene: withBrag(brag("draft-post")), published: [] });
    expect(out).not.toContain("data-linked");
    expect(out).toContain("<article");
  });

  it("글이 연결되지 않은 카드는 눌리지 않는다", () => {
    expect(render(["fixture"], { registry, scene: withBrag(brag()) })).not.toContain("data-linked");
  });

  it("자랑거리 제목은 제목 요소다", () => {
    expect(render(["fixture"], { registry, scene: withBrag(brag()) })).toContain('<h3 class="landing-brag-title">제목입니다</h3>');
  });
});
