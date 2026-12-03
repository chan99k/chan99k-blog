import { describe, it, expect } from "vitest";
import { AppError } from "../../src/errors";
import { failureFields, unhandledLine } from "../../src/interfaces/http/error-log";
import { cronFailedLine } from "../../src/interfaces/http/routes/drill";

const EMAIL = "me@example.com";

describe("처리되지 않은 오류의 로그 줄", () => {
  it("오류의 종류, 메서드, 경로의 모양만 남긴다", () => {
    expect(unhandledLine(new TypeError("무엇이든"), { method: "GET", route: "/api/admin/interview/history/:sessionId", stage: "handler" })).toBe(
      "[unhandled] kind=TypeError method=GET route=/api/admin/interview/history/:sessionId stage=handler",
    );
  });

  it.each([
    `KV GET failed: 503 session:owner:${EMAIL}:abc`,
    `KV PUT failed for transcript%3Aowner%3A${encodeURIComponent(EMAIL)}`,
    `no such user ${EMAIL.toUpperCase()}`,
    "지원자가 쓴 답변의 글자",
    "첫 줄\n둘째 줄",
  ])("오류의 문구(%j)는 어떤 모양이든 싣지 않는다", (message) => {
    const line = unhandledLine(new Error(message), { method: "DELETE", route: "/x", stage: "handler" });
    expect(line).toBe("[unhandled] kind=Error method=DELETE route=/x stage=handler");
  });

  it("종류가 정해진 모양이 아니거나 Error 가 아니면 other 다", () => {
    const odd = new Error("x");
    odd.name = `owner:${EMAIL}`;
    expect(unhandledLine(odd, { method: "GET", route: "/x", stage: "handler" })).toContain("kind=other");
    expect(unhandledLine(`owner:${EMAIL}`, { method: "GET", route: "/x", stage: "handler" })).toContain("kind=other");
    expect(unhandledLine(null, { method: "GET", route: "/x", stage: "handler" })).toContain("kind=other");
  });

  it("경로와 메서드도 정해진 모양이 아니면 other 로 적는다", () => {
    const line = unhandledLine(new Error("x"), { method: "GET\nX", route: `/history/owner:${EMAIL}\n`, stage: `owner:${EMAIL}` });
    expect(line).toBe("[unhandled] kind=Error method=other route=other stage=other");
  });
});

describe("AppError 의 code", () => {
  it("AppError 는 종류 뒤에 code 를 싣는다. code 는 소스에 박힌 상수다", () => {
    const err = new AppError("CORPUS_READ_ERROR", 500, `발행된 글이 없습니다 ${EMAIL}`);
    expect(failureFields(err)).toBe("kind=AppError code=CORPUS_READ_ERROR");
    expect(cronFailedLine(err)).toBe("[drill] cron failed kind=AppError code=CORPUS_READ_ERROR");
    expect(unhandledLine(err, { method: "GET", route: "/x", stage: "handler" })).toBe(
      "[unhandled] kind=AppError code=CORPUS_READ_ERROR method=GET route=/x stage=handler",
    );
  });

  it("Error 에는 code 를 싣지 않는다. 실제 workerd 의 KV 오류는 name 이 Error 라 종류만 남는다", () => {
    expect(failureFields(new Error(`KV GET failed: 503 drill:owner:${EMAIL}`))).toBe("kind=Error");
    expect(cronFailedLine(new TypeError("x"))).toBe("[drill] cron failed kind=TypeError");
  });

  it("code 가 대문자와 밑줄의 모양이 아니면 other 로 적는다", () => {
    expect(failureFields(new AppError(`owner:${EMAIL}`, 500, "x"))).toBe("kind=AppError code=other");
    expect(failureFields(new AppError("BAD\nLINE", 500, "x"))).toBe("kind=AppError code=other");
    expect(failureFields(new AppError("lower_case", 500, "x"))).toBe("kind=AppError code=other");
  });

  it("AppError 의 하위 종류도 code 를 싣는다", () => {
    class Sub extends AppError {
      constructor() {
        super("DELETE_INCOMPLETE", 500, "x");
        this.name = "Sub";
      }
    }
    expect(failureFields(new Sub())).toBe("kind=Sub code=DELETE_INCOMPLETE");
  });

  it("등록 경로에 UUID 모양이 섞이면 대소문자와 위치를 가리지 않고 싣지 않는다 (C9K-452)", () => {
    const at = (route: string) => unhandledLine(new Error("x"), { method: "GET", route, stage: "handler" });
    expect(at("/api/history/11111111-1111-4111-8111-111111111111")).toContain("route=other");
    expect(at("/api/history/11111111-1111-4111-8111-11111111111F/detail")).toContain("route=other");
    expect(at("/api/admin/interview/history/:sessionId")).toContain("route=/api/admin/interview/history/:sessionId");
  });
});
