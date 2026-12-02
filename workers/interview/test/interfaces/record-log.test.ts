import { describe, it, expect, vi } from "vitest";
import { failureKind, logRecordFailure, recordFailureLine } from "../../src/interfaces/http/record-log";

const EMAIL = "me@example.com";

describe("기록 실패 로그", () => {
  it("단계와 오류의 종류만 남긴다", () => {
    expect(recordFailureLine({ stage: "report", cause: new TypeError("무엇이든") })).toBe(
      "[history] record failed stage=report kind=TypeError",
    );
  });

  it.each([
    `put failed for transcript:owner:${EMAIL}:abc`,
    `put failed for transcript%3Aowner%3A${encodeURIComponent(EMAIL)}`,
    `no such user ${EMAIL.toUpperCase()}`,
    "지원자가 쓴 답변의 글자",
    "첫 줄\n둘째 줄",
  ])("오류의 문구(%j)는 어떤 모양이든 싣지 않는다", (message) => {
    const line = recordFailureLine({ stage: "transcript", cause: new Error(message) });
    expect(line).toBe("[history] record failed stage=transcript kind=Error");
  });

  it.each([
    [`owner:${EMAIL}`, "주소가 든 이름"],
    ["Bad\nName", "줄바꿈이 든 이름"],
    ["x".repeat(41), "긴 이름"],
    ["", "빈 이름"],
    ["한글이름", "영문자가 아닌 이름"],
  ])("오류의 name 이 정해진 모양이 아니면(%j) other 로 적는다: %s", (name) => {
    const cause = new Error("m");
    cause.name = name;
    expect(failureKind(cause)).toBe("other");
    expect(recordFailureLine({ stage: "record", cause })).toBe("[history] record failed stage=record kind=other");
  });

  it.each(["문자열로 던진 것", { message: EMAIL }, null, undefined, 42])(
    "Error 가 아닌 원인(%j)은 other 다",
    (cause) => {
      expect(failureKind(cause)).toBe("other");
    },
  );

  it("단계도 정해진 모양이 아니면 other 로 적는다", () => {
    expect(recordFailureLine({ stage: `x\n${EMAIL}`, cause: new Error("m") })).toBe(
      "[history] record failed stage=other kind=Error",
    );
  });

  it("한 줄을 console.error 로 남긴다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      logRecordFailure({ stage: "owner", cause: new RangeError("x") });
      expect(spy.mock.calls).toEqual([["[history] record failed stage=owner kind=RangeError"]]);
    } finally {
      spy.mockRestore();
    }
  });
});
