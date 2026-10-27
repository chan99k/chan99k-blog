import { describe, it, expect } from "vitest";
import { parseAssistantText } from "./assistantText";

const text = (t: string) => ({ kind: "text", text: t });
const code = (t: string) => ({ kind: "code", text: t });

describe("parseAssistantText", () => {
  it("빈 문자열은 블록이 없다 — 스트리밍 첫 순간", () => {
    expect(parseAssistantText("")).toEqual([]);
  });

  it("서식 없는 한 줄은 문단 하나다", () => {
    expect(parseAssistantText("안녕하세요.")).toEqual([
      { kind: "paragraph", lines: [[text("안녕하세요.")]] },
    ]);
  });

  it("빈 줄은 문단을 나누고, 한 번의 줄바꿈은 문단 안 줄로 남는다", () => {
    expect(parseAssistantText("첫 줄\n둘째 줄\n\n새 문단")).toEqual([
      { kind: "paragraph", lines: [[text("첫 줄")], [text("둘째 줄")]] },
      { kind: "paragraph", lines: [[text("새 문단")]] },
    ]);
  });

  it("**굵게**를 굵은 글자로 바꾼다", () => {
    expect(parseAssistantText("**종합 피드백**")).toEqual([
      { kind: "paragraph", lines: [[{ kind: "strong", children: [text("종합 피드백")] }]] },
    ]);
  });

  it("`코드`를 인라인 코드로 바꾼다", () => {
    expect(parseAssistantText("해결책은 `TransactionTemplate` 입니다")).toEqual([
      {
        kind: "paragraph",
        lines: [[text("해결책은 "), code("TransactionTemplate"), text(" 입니다")]],
      },
    ]);
  });

  it("굵게 안의 인라인 코드도 바꾼다", () => {
    expect(parseAssistantText("**`@Transactional` 함정**")).toEqual([
      {
        kind: "paragraph",
        lines: [[{ kind: "strong", children: [code("@Transactional"), text(" 함정")] }]],
      },
    ]);
  });

  it("닫히지 않은 ** 는 글자 그대로 둔다 — 스트리밍 도중의 상태", () => {
    expect(parseAssistantText("**종합 피")).toEqual([
      { kind: "paragraph", lines: [[text("**종합 피")]] },
    ]);
  });

  it("- 로 시작하는 줄들은 순서 없는 목록이다", () => {
    expect(parseAssistantText("- 첫째\n- 둘째")).toEqual([
      { kind: "list", ordered: false, start: 1, items: [[text("첫째")], [text("둘째")]] },
    ]);
  });

  it("목록 앞 줄은 빈 줄 없이도 별도 문단이다 — '강점' 다음에 바로 목록이 오는 피드백 형태", () => {
    expect(parseAssistantText("강점\n- 원인을 정확히 설명했습니다")).toEqual([
      { kind: "paragraph", lines: [[text("강점")]] },
      { kind: "list", ordered: false, start: 1, items: [[text("원인을 정확히 설명했습니다")]] },
    ]);
  });

  it("목록 뒤에 목록 아닌 줄이 오면 목록이 끝나고 문단이 시작된다", () => {
    expect(parseAssistantText("- 항목\n다음 질문입니다")).toEqual([
      { kind: "list", ordered: false, start: 1, items: [[text("항목")]] },
      { kind: "paragraph", lines: [[text("다음 질문입니다")]] },
    ]);
  });

  it("숫자. 로 시작하는 줄들은 순서 있는 목록이고 시작 번호를 지킨다", () => {
    expect(parseAssistantText("2. 둘째\n3. 셋째")).toEqual([
      { kind: "list", ordered: true, start: 2, items: [[text("둘째")], [text("셋째")]] },
    ]);
  });

  it("연도처럼 네 자리 숫자로 시작하는 줄은 목록이 아니다", () => {
    expect(parseAssistantText("2026. 03. 11 에 배포했습니다")).toEqual([
      { kind: "paragraph", lines: [[text("2026. 03. 11 에 배포했습니다")]] },
    ]);
  });

  it("# 제목 줄은 제목 블록이 된다", () => {
    expect(parseAssistantText("### 마지막 질문")).toEqual([
      { kind: "heading", inlines: [text("마지막 질문")] },
    ]);
  });

  it("HTML 은 해석하지 않고 글자로 남긴다", () => {
    expect(parseAssistantText("<img src=x onerror=alert(1)>")).toEqual([
      { kind: "paragraph", lines: [[text("<img src=x onerror=alert(1)>")]] },
    ]);
  });

  it("CRLF 줄바꿈도 같은 결과를 낸다", () => {
    expect(parseAssistantText("- 첫째\r\n- 둘째")).toEqual(parseAssistantText("- 첫째\n- 둘째"));
  });
});
