import { describe, expect, it } from "vitest";
import { getRouteInfo, hidesRail, panelOpenByDefault, panelView, showsChatBar } from "./routeInfo";

const view = (path: string) => panelView(getRouteInfo(path));

describe("panelView", () => {
  it("글 목록류는 같은 패널(분류, 프로젝트별)을 쓴다", () => {
    for (const path of ["/blog", "/blog/category/backend", "/blog/tag/kotlin"]) {
      expect(view(path), path).toEqual({ kind: "blog" });
    }
  });

  it("글 상세와 프로젝트 소개는 자기 slug 를 들고 간다", () => {
    expect(view("/blog/some-post")).toEqual({ kind: "post", slug: "some-post" });
    expect(view("/projects/giftify")).toEqual({ kind: "project", slug: "giftify" });
    expect(view("/projects")).toEqual({ kind: "projects" });
  });

  it("첫 화면, 면접, 글쓰기, 없는 주소에는 패널이 없다", () => {
    for (const path of ["/", "/interview", "/write", "/about-me", "/nope/deep"]) {
      expect(view(path), path).toBeNull();
    }
  });
});

describe("panelOpenByDefault", () => {
  it("글 상세와 프로젝트 소개에서만 펴진 채 시작한다", () => {
    expect(panelOpenByDefault(view("/blog/some-post"))).toBe(true);
    expect(panelOpenByDefault(view("/projects/giftify"))).toBe(true);
    for (const path of ["/blog", "/blog/category/backend", "/projects", "/"]) {
      expect(panelOpenByDefault(view(path)), path).toBe(false);
    }
  });
});

describe("hidesRail, showsChatBar", () => {
  it("레일은 첫 화면에서만 숨는다", () => {
    expect(hidesRail(getRouteInfo("/"))).toBe(true);
    for (const path of ["/blog", "/projects/giftify", "/interview"]) {
      expect(hidesRail(getRouteInfo(path)), path).toBe(false);
    }
  });

  it("채팅바는 자기 입력창이 있는 면접과 글쓰기에서 빠진다", () => {
    for (const path of ["/interview", "/interview/", "/interview/history", "/interview/review", "/write"]) {
      expect(showsChatBar(getRouteInfo(path)), path).toBe(false);
    }
    for (const path of ["/", "/blog", "/blog/some-post", "/projects", "/nope", "/interviewer"]) {
      expect(showsChatBar(getRouteInfo(path)), path).toBe(true);
    }
  });
});

describe("getRouteInfo: 깨진 퍼센트 인코딩", () => {
  // 셸과 채팅바가 렌더 중에 부른다. 던지면 404 안내 대신 화면 전체가 죽는다
  it.each([
    "/projects/%E0%A4%A",
    "/blog/%E0%A4%A",
    "/blog/tag/%ED%83%9C%EA%B7",
    "/blog/category/%",
  ])("%s 는 던지지 않고 other 로 읽는다", (pathname) => {
    expect(getRouteInfo(pathname)).toEqual({ kind: "other" });
  });

  it("정상 인코딩은 그대로 푼다", () => {
    expect(getRouteInfo("/blog/tag/%ED%83%9C%EA%B7%B8")).toEqual({ kind: "blogTag", tag: "태그" });
  });
});
