import { describe, it, expect } from "vitest";
import { unhandledLine } from "../../src/interfaces/http/error-log";

const EMAIL = "me@example.com";

describe("처리되지 않은 오류의 로그 줄", () => {
  it("오류의 종류, 메서드, 경로의 모양만 남긴다", () => {
    expect(unhandledLine(new TypeError("무엇이든"), { method: "GET", route: "/api/admin/interview/history/:sessionId" })).toBe(
      "[unhandled] kind=TypeError method=GET route=/api/admin/interview/history/:sessionId",
    );
  });

  it.each([
    `KV GET failed: 503 session:owner:${EMAIL}:abc`,
    `KV PUT failed for transcript%3Aowner%3A${encodeURIComponent(EMAIL)}`,
    `no such user ${EMAIL.toUpperCase()}`,
    "지원자가 쓴 답변의 글자",
    "첫 줄\n둘째 줄",
  ])("오류의 문구(%j)는 어떤 모양이든 싣지 않는다", (message) => {
    const line = unhandledLine(new Error(message), { method: "DELETE", route: "/x" });
    expect(line).toBe("[unhandled] kind=Error method=DELETE route=/x");
  });

  it("종류가 정해진 모양이 아니거나 Error 가 아니면 other 다", () => {
    const odd = new Error("x");
    odd.name = `owner:${EMAIL}`;
    expect(unhandledLine(odd, { method: "GET", route: "/x" })).toContain("kind=other");
    expect(unhandledLine(`owner:${EMAIL}`, { method: "GET", route: "/x" })).toContain("kind=other");
    expect(unhandledLine(null, { method: "GET", route: "/x" })).toContain("kind=other");
  });

  it("경로와 메서드도 정해진 모양이 아니면 other 로 적는다", () => {
    const line = unhandledLine(new Error("x"), { method: "GET\nX", route: `/history/owner:${EMAIL}\n` });
    expect(line).toBe("[unhandled] kind=Error method=other route=other");
  });
});
