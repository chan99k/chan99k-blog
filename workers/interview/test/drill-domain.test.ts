import { describe, it, expect } from "vitest";
import { drillDate } from "../src/domain/drill/Drill";
import { nextSlug } from "../src/domain/drill/DrillCursor";
import { parseVerdictTail, safeVisibleEnd } from "../src/domain/drill/VerdictTail";
import { buildDrillPrompt, DRILL_INSTRUCTIONS } from "../src/domain/drill/DrillPrompt";
import { uuidv7 } from "../src/domain/drill/Id";
import { INJECTION_DEFENSE } from "../src/domain/interview/Prompt";
import { INTERVIEW_ERROR_CODES, isInterviewErrorCode } from "../src/domain/ErrorCode";

describe("nextSlug", () => {
  const published = ["a", "b", "c"];
  it.each([
    [null, "a"],
    ["a", "b"],
    ["b", "c"],
    ["c", "a"], // 끝에서 처음으로 돈다
    ["gone", "a"], // 발행 목록에서 사라진 슬러그면 처음부터
  ])("lastSlug=%s 다음은 %s", (lastSlug, expected) => {
    expect(nextSlug(published, { lastSlug })).toBe(expected);
  });

  it("빈 목록이면 throw하지 않고 null을 돌려준다", () => {
    expect(nextSlug([], { lastSlug: null })).toBeNull();
    expect(nextSlug([], { lastSlug: "a" })).toBeNull();
  });
});

describe("parseVerdictTail", () => {
  const TAIL =
    '<self turn="2">stuck</self><verdict turn="2">insufficient</verdict><reason>트랜잭션 경계를 빼먹었다.</reason>';

  it("정상 꼬리를 떼어내고 필드를 채운다", () => {
    const r = parseVerdictTail(`좋습니다. 다음 질문입니다.\n${TAIL}`);
    expect(r).toEqual({
      visible: "좋습니다. 다음 질문입니다.",
      turn: 2,
      selfReport: "stuck",
      modelVerdict: "insufficient",
      modelReason: "트랜잭션 경계를 빼먹었다.",
      done: false,
    });
  });

  it("태그 사이 공백과 줄바꿈, 끝의 <done/>을 허용한다", () => {
    const r = parseVerdictTail(
      '마지막입니다.\n\n<self turn="5">answered</self>\n  <verdict turn="5">sufficient</verdict>\n<reason>충분하다.</reason>\n<done/>\n',
    );
    expect(r.visible).toBe("마지막입니다.");
    expect(r.selfReport).toBe("answered");
    expect(r.modelVerdict).toBe("sufficient");
    expect(r.done).toBe(true);
  });

  it("<reason>이 없으면 modelReason만 null이다", () => {
    const r = parseVerdictTail(
      '질문.<self turn="3">answered</self><verdict turn="3">wrong</verdict>',
    );
    expect(r.modelVerdict).toBe("wrong");
    expect(r.modelReason).toBeNull();
    expect(r.visible).toBe("질문.");
  });

  it("본문 중간의 꼬리도 떼어내고 앞뒤 텍스트를 잇는다", () => {
    const r = parseVerdictTail(`앞 문단\n\n${TAIL}\n\n뒤 문단`);
    expect(r.visible).toBe("앞 문단\n\n뒤 문단");
    expect(r.modelVerdict).toBe("insufficient");
  });

  it("2026-09-28 첫 실측의 모양: 질문, 꼬리, 마무리 문단 순서", () => {
    // 모델이 "꼬리는 맨 끝" 지시를 어겼다. 파서가 끝에서만 찾던 시절에는 꼬리가 화면에 새고
    // 5턴 판정이 null로 저장됐다
    const reply =
      "그 키를 그대로 두면 어떤 문제가 생기나요?\n\n" +
      '<self turn="5">answered</self>\n<verdict turn="5">sufficient</verdict>\n' +
      "<reason>원자성의 핵심을 짚었다.</reason>\n<done/>\n\n" +
      "오늘 다룬 핵심은 원자성 문제였습니다.";
    const r = parseVerdictTail(reply);
    expect(r).toEqual({
      visible: "그 키를 그대로 두면 어떤 문제가 생기나요?\n\n오늘 다룬 핵심은 원자성 문제였습니다.",
      turn: 5,
      selfReport: "answered",
      modelVerdict: "sufficient",
      modelReason: "원자성의 핵심을 짚었다.",
      done: true,
    });
    expect(r.visible).not.toMatch(/<self|<verdict|<reason|<done/);
  });

  it.each([
    ["알 수 없는 enum", '본문<self turn="2">maybe</self><verdict turn="2">sufficient</verdict>'],
    ["꼬리 없음", "첫 질문입니다."],
    ["빈 문자열", ""],
  ])("%s는 꼬리 없음으로 처리한다", (_, full) => {
    const r = parseVerdictTail(full);
    expect(r).toEqual({
      visible: full,
      turn: null,
      selfReport: null,
      modelVerdict: null,
      modelReason: null,
      done: false,
    });
  });
});

describe("buildDrillPrompt", () => {
  it("페르소나, 글 하나, 드릴 지시, 인젝션 방어를 순서대로 담는다", () => {
    const out = buildDrillPrompt("너는 면접관이다", "글 A 본문");
    const idx = [
      out.indexOf("너는 면접관이다"),
      out.indexOf("글 A 본문"),
      out.indexOf(DRILL_INSTRUCTIONS),
      out.indexOf(INJECTION_DEFENSE),
    ];
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(out).not.toContain("글 B");
  });

  it("지시문이 파서와 같은 꼬리 태그를 가르친다 (둘은 한 쌍)", () => {
    for (const tag of ['<self turn="N">', "</self>", '<verdict turn="N">', "</verdict>", "<reason>", "</reason>", "<done/>"]) {
      expect(DRILL_INSTRUCTIONS).toContain(tag);
    }
    for (const v of ["stuck", "answered", "sufficient", "insufficient", "wrong"]) {
      expect(DRILL_INSTRUCTIONS).toContain(v);
    }
  });

  it("지원자를 저자로 대하고 글은 드러내지 않는다 (2026-09-28 첫 실측 피드백)", () => {
    // 첫 실측에서 "글에서는 어떻게 막아야 한다고 제안하나요?"처럼 제3자 독해 문제로 물었다
    expect(DRILL_INSTRUCTIONS).toContain("지원자는 이 글을 직접 쓴 사람이다");
    expect(DRILL_INSTRUCTIONS).toContain("보이는 텍스트에서 글을 언급하지 않는다");
    // 판정 기준도 글을 잣대로 드러내지 않는다. 글은 면접관만 아는 배경이다
    const verdictRules = DRILL_INSTRUCTIONS.slice(DRILL_INSTRUCTIONS.indexOf("- verdict:"));
    expect(verdictRules).not.toMatch(/글의 내용|글의 표현|글과 어긋|글의 대목/);
  });

  it("모델이 보는 텍스트에 내부 이름 '드릴'이 없다 (화면 용어는 오늘의 질문)", () => {
    expect(buildDrillPrompt("p", "글")).not.toContain("드릴");
  });
});

describe("drillDate", () => {
  it("Asia/Seoul 자정을 경계로 날짜가 바뀐다", () => {
    expect(drillDate(new Date("2026-09-22T15:00:00Z"))).toBe("2026-09-23");
    expect(drillDate(new Date("2026-09-22T14:59:59Z"))).toBe("2026-09-22");
  });
});

describe("uuidv7", () => {
  const zeros = new Uint8Array(10);

  it("시각을 앞 48비트에 담고 version 7, variant 10을 세운다", () => {
    const id = uuidv7(0x0190_0000_0000, zeros);
    expect(id).toBe("01900000-0000-7000-8000-000000000000");
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("난수 바이트가 있어도 version, variant 비트는 유지된다", () => {
    const id = uuidv7(1, new Uint8Array(10).fill(0xff));
    expect(id).toBe("00000000-0001-7fff-bfff-ffffffffffff");
  });

  it("ms가 커지면 문자열 정렬도 커진다", () => {
    const ids = [1, 2, 1_000, 1_758_585_600_000].map((ms) => uuidv7(ms, zeros));
    expect([...ids].sort()).toEqual(ids);
  });
});

describe("drill error codes", () => {
  it("DRILL_NOT_FOUND, DRILL_NOT_OPEN이 닫힌 목록에 있다", () => {
    expect(INTERVIEW_ERROR_CODES).toContain("DRILL_NOT_FOUND");
    expect(isInterviewErrorCode("DRILL_NOT_OPEN")).toBe(true);
  });
});

describe("safeVisibleEnd", () => {
  it.each([
    ["평범한 문장", 6],
    ["질문입니다 <", 6],
    ["질문입니다 <s", 6],
    ["질문입니다 <sel", 6],
    ["질문입니다 <self turn=\"2\">stuck", 6],
    ["a < b 이다", 8],
    ["<", 0],
  ])("%j -> %i", (full, end) => {
    expect(safeVisibleEnd(full)).toBe(end);
  });
});
