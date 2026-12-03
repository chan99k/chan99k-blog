import { describe, it, expect, vi } from "vitest";
import { CorruptRecordError } from "../../src/errors";
import { logUnhandled, unhandledLine } from "../../src/interfaces/http/error-log";

const EMAIL = "me@example.com";
const AT = { method: "GET", route: "/api/admin/interview/history/:sessionId" };

describe("처리되지 않은 오류의 로그", () => {
  it("종류, 분류, 메서드, 경로의 틀만 남긴다", () => {
    expect(unhandledLine(new TypeError("무엇이든"), AT)).toBe(
      "[unhandled] kind=TypeError class=unexpected method=GET route=/api/admin/interview/history/:sessionId",
    );
  });

  it.each([
    `KV GET failed for session:owner:${EMAIL}:abc`,
    `session%3Aowner%3A${encodeURIComponent(EMAIL)}`,
    EMAIL.toUpperCase(),
    "첫 줄\n둘째 줄",
  ])("오류의 문구(%j)는 어떤 모양이든 싣지 않는다", (message) => {
    const line = unhandledLine(new Error(message), AT);
    expect(line).toBe(
      "[unhandled] kind=Error class=unexpected method=GET route=/api/admin/interview/history/:sessionId",
    );
  });

  it("손상된 기록은 corrupt 로 분류한다", () => {
    expect(unhandledLine(new CorruptRecordError("record"), AT)).toContain("kind=CorruptRecordError class=corrupt");
  });

  it("name 에 주소가 들어 있으면 other 로 적는다", () => {
    const err = new Error("m");
    err.name = `owner:${EMAIL}`;
    expect(unhandledLine(err, AT)).toContain("kind=other ");
  });

  it.each([
    [{ method: "GET", route: `/history/${EMAIL}` }, "route=other"],
    [{ method: "GET", route: "/a\nb" }, "route=other"],
    [{ method: "get\n", route: "/a" }, "method=other"],
  ])("정해진 모양이 아닌 메서드와 경로(%j)는 other 다", (at, expected) => {
    const line = unhandledLine(new Error("m"), at);
    expect(line).toContain(expected);
    expect(line).not.toContain(EMAIL);
    expect(line).not.toContain("\n");
  });

  it("Error 가 아닌 것을 던져도 한 줄이다", () => {
    expect(unhandledLine({ message: EMAIL }, AT)).toContain("kind=other class=unexpected");
  });

  it("console.error 에 문자열 하나만 넘긴다. 오류 객체를 넘기지 않는다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      logUnhandled(new Error(EMAIL), AT);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]).toHaveLength(1);
      expect(typeof spy.mock.calls[0][0]).toBe("string");
      expect(String(spy.mock.calls[0][0])).not.toContain(EMAIL);
    } finally {
      spy.mockRestore();
    }
  });
});
