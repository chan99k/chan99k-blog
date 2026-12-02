import { describe, expect, it } from "vitest";
import { getRouteInfo, topBarHiddenFrom } from "./routeInfo";

/**
 * 상단바가 사라지는 폭은 사이드바가 자리를 잡는 폭과 맞아야 한다. 어긋나면 버튼 없이 사이드바도
 * 없는 구간(내용에 닿을 수 없음)이나, 상단바와 레일이 겹치는 구간이 생긴다.
 */
describe("topBarHiddenFrom", () => {
  it("글 상세는 우측 사이드바(목차)가 나오는 xl 부터 상단바가 사라진다", () => {
    expect(topBarHiddenFrom(getRouteInfo("/blog/some-post"))).toBe("xl");
  });

  it("좌측 사이드바가 있는 페이지는 lg 부터 사라진다", () => {
    for (const path of ["/blog", "/blog/category/spring", "/blog/tag/kotlin", "/projects", "/projects/giftify"]) {
      expect(topBarHiddenFrom(getRouteInfo(path)), path).toBe("lg");
    }
  });

  it("사이드바가 없는 페이지는 레일이 나오는 md 부터 사라진다", () => {
    for (const path of ["/", "/interview", "/about-me", "/write"]) {
      expect(topBarHiddenFrom(getRouteInfo(path)), path).toBe("md");
    }
  });
});
