import { describe, it, expect } from "vitest";
import {
  CLOSING_DIRECTIVE,
  parseClosingReport,
  REPORT_FORMAT_SECTION,
  REPORT_TAIL_FORMAT,
  safeReportEnd,
  withClosingDirective,
  withReportFormat,
} from "../src/domain/interview/ClosingReport";

const TAIL =
  "<report><summary>요약</summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>다음</next></report>";

describe("parseClosingReport - 정상", () => {
  it("본문 뒤에 정상 꼬리가 있으면 visible은 본문, report 네 필드가 채워진다", () => {
    const full = `여기까지 답변 감사합니다.   ${TAIL}`;
    const parsed = parseClosingReport(full);
    expect(parsed.visible).toBe("여기까지 답변 감사합니다.");
    expect(parsed.report).toEqual({
      summary: "요약",
      strengths: "강점",
      weaknesses: "약점",
      next: "다음",
    });
  });

  it("태그 사이 줄바꿈과 공백을 허용하고 필드 값은 trim된다", () => {
    const full = `본문입니다.
<report>
  <summary>  요약  </summary>
  <strengths>
    강점
  </strengths>
  <weaknesses>  약점  </weaknesses>
  <next>  다음  </next>
</report>`;
    const parsed = parseClosingReport(full);
    expect(parsed.report).toEqual({
      summary: "요약",
      strengths: "강점",
      weaknesses: "약점",
      next: "다음",
    });
  });

  it("본문 중간의 꼬리도 떼어내고 앞뒤 텍스트를 \\n\\n 으로 잇는다", () => {
    const full = `앞부분\n${TAIL}\n뒷부분`;
    const parsed = parseClosingReport(full);
    expect(parsed.visible).toBe("앞부분\n\n뒷부분");
    expect(parsed.report).not.toBeNull();
  });
});

describe("parseClosingReport - 닫는 태그 이름이 틀린 꼬리", () => {
  it("strengths 를 </weaknesses> 로 닫아도 네 필드를 읽고 꼬리를 화면에서 뗀다", () => {
    // 2026-12-01 실제 응답의 모양이다. 이때 리포트가 null 이 되어 태그째 화면에 나갔다
    const full = `종합 피드백입니다. <report><summary>요약</summary><strengths>강점</weaknesses><weaknesses>약점</weaknesses><next>다음</next></report>`;
    const parsed = parseClosingReport(full);
    expect(parsed.visible).toBe("종합 피드백입니다.");
    expect(parsed.report).toEqual({
      summary: "요약",
      strengths: "강점",
      weaknesses: "약점",
      next: "다음",
    });
  });

  it("닫는 태그가 모두 다른 항목 이름이어도 여는 태그의 순서대로 읽는다", () => {
    const full = `본문 <report><summary>요약</next><strengths>강점</summary><weaknesses>약점</strengths><next>다음</weaknesses></report>`;
    expect(parseClosingReport(full).report).toEqual({
      summary: "요약",
      strengths: "강점",
      weaknesses: "약점",
      next: "다음",
    });
  });
});

describe("parseClosingReport - 깨진 형식", () => {
  it.each<[string, string]>([
    ["꼬리 없음", "그냥 본문입니다"],
    ["빈 문자열", ""],
    [
      "</report> 누락",
      `본문 <report><summary>요약</summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>다음</next>`,
    ],
    [
      "strengths와 summary 순서 뒤바뀜",
      `본문 <report><strengths>강점</strengths><summary>요약</summary><weaknesses>약점</weaknesses><next>다음</next></report>`,
    ],
    [
      "next 누락",
      `본문 <report><summary>요약</summary><strengths>강점</strengths><weaknesses>약점</weaknesses></report>`,
    ],
    [
      "summary가 공백뿐",
      `본문 <report><summary>   </summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>다음</next></report>`,
    ],
    [
      "strengths가 공백뿐",
      `본문 <report><summary>요약</summary><strengths>   </strengths><weaknesses>약점</weaknesses><next>다음</next></report>`,
    ],
    [
      "weaknesses가 공백뿐",
      `본문 <report><summary>요약</summary><strengths>강점</strengths><weaknesses>   </weaknesses><next>다음</next></report>`,
    ],
    [
      "next가 공백뿐",
      `본문 <report><summary>요약</summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>   </next></report>`,
    ],
  ])("%s -> { visible: full, report: null }", (_name, full) => {
    const parsed = parseClosingReport(full);
    expect(parsed).toEqual({ visible: full, report: null });
  });
});

describe("parseClosingReport - 짝 검사", () => {
  it("REPORT_TAIL_FORMAT의 \"...\" 를 각기 다른 텍스트로 바꾼 문자열을 parse하면 report가 null이 아니다", () => {
    const filled = REPORT_TAIL_FORMAT.replace(
      "<summary>...</summary>",
      "<summary>요약내용</summary>",
    )
      .replace("<strengths>...</strengths>", "<strengths>강점내용</strengths>")
      .replace("<weaknesses>...</weaknesses>", "<weaknesses>약점내용</weaknesses>")
      .replace("<next>...</next>", "<next>다음내용</next>");
    const parsed = parseClosingReport(`본문 ${filled}`);
    expect(parsed.report).not.toBeNull();
  });
});

describe("REPORT_FORMAT_SECTION", () => {
  it("REPORT_TAIL_FORMAT과 필수 문구를 포함한다", () => {
    expect(REPORT_FORMAT_SECTION).toContain(REPORT_TAIL_FORMAT);
    expect(REPORT_FORMAT_SECTION).toContain("# 종료 리포트 형식");
    expect(REPORT_FORMAT_SECTION).toContain("그 외 응답에는 붙이지 않는다");
    expect(REPORT_FORMAT_SECTION).toContain("네 항목 모두 비워 두지 않는다");
  });
});

describe("CLOSING_DIRECTIVE", () => {
  it("REPORT_TAIL_FORMAT도 <report도 포함하지 않는다", () => {
    expect(CLOSING_DIRECTIVE).not.toContain(REPORT_TAIL_FORMAT);
    expect(CLOSING_DIRECTIVE).not.toContain("<report");
  });

  it("새 질문을 하지 않는다와 종료 리포트 형식을 포함한다", () => {
    expect(CLOSING_DIRECTIVE).toContain("새 질문을 하지 않는다");
    expect(CLOSING_DIRECTIVE).toContain("종료 리포트 형식");
  });
});

describe("withReportFormat / withClosingDirective", () => {
  it('withReportFormat("S")는 "S"로 시작하고 REPORT_FORMAT_SECTION으로 끝난다', () => {
    const result = withReportFormat("S");
    expect(result.startsWith("S")).toBe(true);
    expect(result.endsWith(REPORT_FORMAT_SECTION)).toBe(true);
  });

  it("withClosingDirective(withReportFormat(S))에서 REPORT_FORMAT_SECTION이 CLOSING_DIRECTIVE보다 앞에 있고, 결과는 CLOSING_DIRECTIVE로 끝난다", () => {
    const result = withClosingDirective(withReportFormat("S"));
    expect(result.indexOf(REPORT_FORMAT_SECTION)).toBeLessThan(result.indexOf(CLOSING_DIRECTIVE));
    expect(result.endsWith(CLOSING_DIRECTIVE)).toBe(true);
  });
});

describe("safeReportEnd", () => {
  it.each<[string, number]>([
    ["평범한 문장", 6],
    ["마무리 <", 4],
    ["마무리 <rep", 4],
    ["마무리 <report><summary>요약", 4],
    ["a < b 이다", 8],
    ["보고서 <rx", 7],
    ["<", 0],
  ])("%s -> %i", (input, expected) => {
    expect(safeReportEnd(input)).toBe(expected);
  });
});
