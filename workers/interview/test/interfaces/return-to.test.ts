import { describe, it, expect } from "vitest";
import { safeReturnPath } from "../../src/interfaces/http/return-to";

describe("safeReturnPath", () => {
  it.each([
    ["/interview", "/interview"],
    ["/interview?q=2026-12-02", "/interview?q=2026-12-02"],
    ["/interview?q=java-gc-pause#top", "/interview?q=java-gc-pause#top"],
    ["/write", "/write"],
    ["/", "/"],
  ])("같은 오리진의 경로 %j 는 그대로 돌려준다", (raw, expected) => {
    expect(safeReturnPath(raw)).toBe(expected);
  });

  it.each([undefined, null, ""])("값이 없으면(%j) / 다", (raw) => {
    expect(safeReturnPath(raw)).toBe("/");
  });

  it.each([
    "https://evil.example/",
    "http://evil.example/interview",
    "//evil.example/interview",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
    "interview",
    "?q=1",
  ])("다른 곳으로 나갈 수 있는 %j 는 / 로 바꾼다", (raw) => {
    expect(safeReturnPath(raw)).toBe("/");
  });

  it("점 경로는 풀어서 같은 오리진 안에 둔다", () => {
    expect(safeReturnPath("/a/../interview")).toBe("/interview");
  });

  it.each(["/admin", "/admin?next=/admin", "/admin/x"])(
    "로그인 경로 자신(%j)으로는 돌려보내지 않는다",
    (raw) => {
      expect(safeReturnPath(raw)).toBe("/");
    },
  );
});
