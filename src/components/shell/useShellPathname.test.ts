import { describe, expect, it } from "vitest";
import { getRouteInfo, panelView, showsChatBar } from "@/lib/routeInfo";
import { NOT_FOUND_SEGMENT_KEY } from "next/dist/shared/lib/segment";
import { NOT_FOUND_PATH, NOT_FOUND_SEGMENT, shellPathnameOf } from "./useShellPathname";

// 워커는 없는 주소에 out/404.html 을 원래 주소 그대로 내준다. 그 HTML 은 주소를 모른 채 그려졌으므로
// 셸은 브라우저의 주소가 무엇이든 같은 모양이어야 한다(아니면 하이드레이션이 깨진다, React #418).
const NOT_FOUND_TREE = [NOT_FOUND_SEGMENT];
const MISSING = ["/blog/nosuch", "/blog/tag/nosuch", "/blog/category/nosuch", "/projects/nosuch", "/interview/nosuch", "/x/y"];

describe("shellPathnameOf", () => {
  it("라우트 트리가 not-found 면 브라우저의 주소와 무관하게 같은 주소를 돌려준다", () => {
    for (const pathname of MISSING) {
      expect(shellPathnameOf(pathname, NOT_FOUND_TREE)).toBe(NOT_FOUND_PATH);
    }
    expect(shellPathnameOf(null, NOT_FOUND_TREE)).toBe(NOT_FOUND_PATH);
  });

  it("404 화면의 셸은 어느 주소에서든 패널이 없고 채팅바가 있다", () => {
    const shapes = MISSING.map((pathname) => {
      const info = getRouteInfo(shellPathnameOf(pathname, NOT_FOUND_TREE));
      return { kind: info.kind, panel: panelView(info), chatBar: showsChatBar(info) };
    });
    expect(new Set(shapes.map((s) => JSON.stringify(s))).size).toBe(1);
    expect(shapes[0]).toEqual({ kind: "other", panel: null, chatBar: true });
  });

  it("있는 화면에서는 브라우저의 주소를 그대로 쓴다", () => {
    expect(shellPathnameOf("/blog/some-post", ["blog", "some-post"])).toBe("/blog/some-post");
    expect(shellPathnameOf("/projects/giftify", ["projects", "giftify"])).toBe("/projects/giftify");
    expect(shellPathnameOf("/", [])).toBe("/");
  });

  it("주소를 아직 모르면 첫 화면으로 본다", () => {
    expect(shellPathnameOf(null, [])).toBe("/");
  });

  it("트리의 첫 세그먼트가 아닌 곳에 같은 이름이 있어도 404 로 보지 않는다", () => {
    expect(shellPathnameOf("/blog/_not-found", ["blog", "/_not-found"])).toBe("/blog/_not-found");
  });

  it("404 세그먼트의 이름이 설치된 Next 의 내부 상수와 같다", () => {
    // Next 를 올렸을 때 이름이 바뀌면 여기서 걸린다. 걸리면 NOT_FOUND_SEGMENT 를 새 이름에 맞추고,
    // 없는 주소(/blog/없는글)에서 하이드레이션 오류가 나지 않는지 브라우저로 다시 확인한다
    expect(NOT_FOUND_SEGMENT).toBe(NOT_FOUND_SEGMENT_KEY);
  });
});
