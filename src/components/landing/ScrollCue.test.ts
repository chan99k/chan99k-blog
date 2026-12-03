import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ScrollCue from "./ScrollCue";

describe("ScrollCue", () => {
  const html = renderToStaticMarkup(createElement(ScrollCue, { targetId: "scene-giftify", label: "프로젝트" }));

  it("JS 가 없어도 첫 장면으로 가는 실제 링크이고 이름이 있다", () => {
    expect(html).toContain('<a href="#scene-giftify"');
    expect(html).toContain("<span>프로젝트</span>");
  });

  it("서버 렌더에서는 보이는 상태다. 장식 아이콘은 읽히지 않는다", () => {
    expect(html).toContain('data-scrolled="false"');
    expect(html).toContain('aria-hidden="true"');
  });
});
