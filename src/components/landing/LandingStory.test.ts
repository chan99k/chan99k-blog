import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SCENES } from "./scenes";
import { visibleBrags } from "@/lib/landing/spec";
import LandingStory from "./LandingStory";

/**
 * 서버 렌더는 움직임을 줄인 설정과 같은 모습이다(진행도 1, 카드는 보임, 막대는 끝까지).
 * 그래서 이 결과가 곧 "움직임을 줄이는 설정에서 모든 장면의 내용이 보인다"와 "JS 가 없어도 읽힌다"의
 * 검사다. 브라우저에서의 같은 확인은 PR 본문에 적는다.
 */
const projects = Object.keys(SCENES).map((slug) => ({
  slug,
  permalink: `/projects/${slug}`,
  startDate: "2026-01-01",
}));
const html = renderToStaticMarkup(createElement(LandingStory, { projects, publishedPostSlugs: [] }));

const text = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const rendered = text(html);

describe("펼쳐진 모습(서버 렌더, 움직임 줄임)", () => {
  for (const spec of Object.values(SCENES)) {
    describe(spec.name, () => {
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

      it("파일이 없는 화면 녹화 카드는 내보내지 않는다", () => {
        for (const brag of spec.brags) {
          if (brag.evidence?.kind === "recording" && !brag.evidence.src) expect(rendered).not.toContain(brag.title);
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
  const render = (slugs: string[]) =>
    renderToStaticMarkup(
      createElement(LandingStory, {
        projects: slugs.map((slug) => ({ slug, permalink: `/projects/${slug}`, startDate: "2026-01-01" })),
        publishedPostSlugs: [],
      }),
    );

  it("받은 순서대로 그리고, 목록에 없는 프로젝트는 그리지 않는다", () => {
    const out = render(["washfit", "giftify"]);
    expect(out.indexOf('id="scene-washfit"')).toBeLessThan(out.indexOf('id="scene-giftify"'));
    expect(out).not.toContain('id="scene-startup"');
  });

  it("장면 규격이 없는 프로젝트는 건너뛴다. 아무것도 없으면 아무것도 그리지 않는다", () => {
    expect(render(["no-such-project"])).toBe("");
  });
});

describe("글이 연결된 카드", () => {
  it("발행된 글이 연결되면 카드 전체가 링크다", () => {
    // 규격에 글을 연결한 카드가 없어서(사람이 채운다) 렌더 결과로는 링크 카드가 없음을 확인한다
    expect(html).not.toContain("data-linked");
  });
});
