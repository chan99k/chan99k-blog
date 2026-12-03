import { describe, it, expect, vi } from "vitest";
import { AppError } from "../../src/errors";
import {
  failureKind,
  incompleteDeleteLine,
  listSkippedLine,
  logListSkipped,
  logRecordFailure,
  logUnreadableSections,
  recordFailureLine,
  unavailableSectionsLine,
  unreadableSectionsLine,
} from "../../src/interfaces/http/record-log";
import { classifiedLine, reviewSkippedLine } from "../../src/interfaces/http/record-log";

const EMAIL = "me@example.com";

describe("기록 실패 로그", () => {
  it("단계와 오류의 종류만 남긴다", () => {
    expect(recordFailureLine({ stage: "report", cause: new TypeError("무엇이든") })).toBe(
      "[history] record failed stage=report kind=TypeError",
    );
  });

  it("AppError 이면 code 도 남긴다(failureFields 와 같다)", () => {
    expect(recordFailureLine({ stage: "report", cause: new AppError("RECORD_UNREADABLE", 500, `owner:${EMAIL}`) })).toBe(
      "[history] record failed stage=report kind=AppError code=RECORD_UNREADABLE",
    );
    expect(recordFailureLine({ stage: "report", cause: new AppError(`owner:${EMAIL}`, 500, "x") })).toBe(
      "[history] record failed stage=report kind=AppError code=other",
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

describe("목록에서 빠진 기록의 로그", () => {
  const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  it("빠진 것이 없으면 남기지 않는다", () => {
    expect(listSkippedLine([])).toBeNull();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      logListSkipped([]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("건수, 이유별 건수, 세션 id 를 한 줄로 남긴다", () => {
    const line = listSkippedLine([
      { sessionId: ID(1), reason: "unreadable" },
      { sessionId: ID(2), reason: "version" },
      { sessionId: ID(3), reason: "unreadable" },
    ]);
    expect(line).toBe(`[history] list skipped count=3 reasons=unreadable:2,version:1 ids=${ID(1)},${ID(2)},${ID(3)}`);
  });

  it("세션 id 가 UUID 모양이 아니면 그 글자를 찍지 않는다", () => {
    const line = listSkippedLine([{ sessionId: `x\n${EMAIL}`, reason: "error" }]);
    expect(line).toBe("[history] list skipped count=1 reasons=error:1 ids=other");
  });

  it("세션 id 는 열 개까지만 싣고 건수는 전부 센다", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ sessionId: ID(i), reason: "error" }));
    const line = listSkippedLine(many) ?? "";
    expect(line).toContain("count=25");
    expect(line.split("ids=")[1].split(",")).toHaveLength(10);
  });
});

describe("읽지 못한 구획의 로그", () => {
  const ID = "00000000-0000-4000-8000-000000000001";

  it("구획 이름만 남기고, 없으면 남기지 않는다", () => {
    expect(unreadableSectionsLine(ID, [])).toBeNull();
    expect(unreadableSectionsLine(ID, ["transcript", "report"])).toBe(
      `[history] unreadable session=${ID} sections=transcript,report`,
    );
    expect(unreadableSectionsLine(EMAIL, [`bad\n${EMAIL}`])).toBe("[history] unreadable session=other sections=other");
  });

  it("저장소의 실패로 못 내준 구획은 다른 줄로 남긴다", () => {
    expect(unavailableSectionsLine(ID, [])).toBeNull();
    expect(unavailableSectionsLine(ID, ["transcript"])).toBe(`[history] unavailable session=${ID} sections=transcript`);
  });

  it("한 줄을 console.error 로 남긴다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      logUnreadableSections(ID, ["report"]);
      expect(spy.mock.calls).toEqual([[`[history] unreadable session=${ID} sections=report`]]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("손상된 기록의 지우기가 일부 실패한 로그", () => {
  it("세션 id 와 남은 구획만 싣는다", () => {
    expect(incompleteDeleteLine("11111111-1111-4111-8111-111111111111", ["transcript", "record"])).toBe(
      "[history] delete incomplete session=11111111-1111-4111-8111-111111111111 remaining=transcript,record",
    );
  });

  it("세션 id 가 UUID 모양이 아니면 other 로 적는다", () => {
    expect(incompleteDeleteLine(`owner:${EMAIL}`, ["record"])).toBe("[history] delete incomplete session=other remaining=record");
  });

  it("구획 이름도 정해진 모양이 아니면 other 다", () => {
    expect(incompleteDeleteLine("11111111-1111-4111-8111-111111111111", [`owner:${EMAIL}`])).toContain("remaining=other");
  });
});

describe("승인 화면의 로그 (조각 7b)", () => {
  const ID = "11111111-1111-4111-8111-111111111111";

  it("뽑은 결과는 건수만 싣고 후보의 글자를 싣지 않는다", () => {
    const line = classifiedLine(ID, {
      candidates: [{ text: "후보 문단의 글자" }],
      dropped: 2,
      truncated: false,
      calledModel: true,
    });
    expect(line).toBe(`[review] classified session=${ID} kept=1 dropped=2 truncated=false model=true`);
    expect(line).not.toContain("후보 문단");
  });

  it("세션 id 모양이 아니면 other 로 적는다", () => {
    expect(classifiedLine("owner:me@example.com", { candidates: [], dropped: 0, truncated: false, calledModel: false })).toContain(
      "session=other",
    );
  });

  it("목록에서 뺀 후보 문서는 [review] 머리로 적는다", () => {
    expect(reviewSkippedLine([])).toBeNull();
    expect(reviewSkippedLine([{ sessionId: ID, reason: "unreadable" }])).toBe(
      `[review] list skipped count=1 reasons=unreadable:1 ids=${ID}`,
    );
  });
});
