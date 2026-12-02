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

  // 원본에는 "//" 가 맨 앞에 없지만, URL 파서가 점 경로를 풀고 나면 결과가 "//host" 가 된다.
  // 브라우저는 그 Location 을 다른 호스트로 읽는다 (PR #14 리뷰에서 재현)
  it.each([
    "/.//evil.example",
    "/a/..//evil.example/x",
    "/..//evil.example",
    "/%2e//evil.example",
    "/a/%2e%2e//evil.example",
    "/.%2e//evil.example",
    "/././/evil.example?x=1",
  ])("점 경로를 풀면 //host 가 되는 %j 는 / 로 바꾼다", (raw) => {
    expect(safeReturnPath(raw)).toBe("/");
  });

  it("어떤 입력이든 결과는 같은 오리진에 머문다", () => {
    const inputs = [
      "/.//evil.example", "/a/..//evil.example/x", "/%2e//evil.example", "/%252e//evil.example",
      "/interview//x", "/interview/..//..//evil.example", "/;//evil.example", "/?//evil.example",
      "/#//evil.example", "/%2f%2fevil.example", "/%5cevil.example", "/interview?q=2026-12-02",
    ];
    for (const raw of inputs) {
      const out = safeReturnPath(raw);
      expect(out.startsWith("/"), raw).toBe(true);
      expect(out.startsWith("//"), raw).toBe(false);
      expect(new URL(out, "https://blog.example").origin, raw).toBe("https://blog.example");
    }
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

  // Hono 는 경로를 디코딩한 뒤 매칭한다. /%61dmin 은 /admin 라우트에 닿는다
  it.each(["/%61dmin", "/%61dmin?next=/interview", "/%61%64%6d%69%6e/x", "/a%64min", "/admin%2Fx"])(
    "퍼센트 인코딩으로 적은 로그인 경로(%j)로도 돌려보내지 않는다",
    (raw) => {
      expect(safeReturnPath(raw)).toBe("/");
    },
  );

  it.each(["/%zz", "/interview%", "/%E0%A4%A"])("디코딩할 수 없는 경로(%j)는 / 로 바꾼다", (raw) => {
    expect(safeReturnPath(raw)).toBe("/");
  });

  it("인코딩된 글자가 있어도 로그인 경로가 아니면 그대로 돌려준다", () => {
    expect(safeReturnPath("/blog/%ED%95%9C%EA%B8%80")).toBe("/blog/%ED%95%9C%EA%B8%80");
    // 한 번 디코딩한 결과가 /%61dmin 이라 Hono 의 /admin 에 매칭되지 않는다
    expect(safeReturnPath("/%2561dmin")).toBe("/%2561dmin");
  });
});
