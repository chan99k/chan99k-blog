import { describe, expect, it } from "vitest";
import { expressionText, numberParagraphs, type HastNode } from "./paragraphs";

const text = (value: string): HastNode => ({ type: "text", value });
const el = (tagName: string, children: HastNode[] = [], id?: string): HastNode => ({
  type: "element",
  tagName,
  properties: id ? { id } : {},
  children,
});
const p = (value: string) => el("p", [text(value)]);
const h2 = (title: string, id: string) => el("h2", [text(title)], id);
const root = (...children: HastNode[]): HastNode => ({ type: "root", children });

describe("numberParagraphs", () => {
  it("문단 id 는 섹션 id 와 섹션 안의 순번이다", () => {
    const tree = root(p("서두"), h2("배경", "배경"), p("하나"), p("둘"), h2("결정", "결정"), p("셋"));
    const { paragraphs } = numberParagraphs(tree);
    expect(paragraphs.map((x) => x.id)).toEqual(["p-1", "p-배경-1", "p-배경-2", "p-결정-1"]);
  });

  it("HTML 의 문단 요소에 같은 id 가 들어간다", () => {
    const para = p("글자");
    numberParagraphs(root(h2("배경", "bg"), para));
    expect(para.properties?.id).toBe("p-bg-1");
  });

  it("섹션 목록과 문단의 섹션 id 를 돌려준다", () => {
    const { sections, paragraphs } = numberParagraphs(root(p("서두"), h2("배경", "bg"), p("하나")));
    expect(sections).toEqual([{ id: "bg", title: "배경" }]);
    expect(paragraphs.map((x) => x.section)).toEqual(["", "bg"]);
    expect(paragraphs[1].text).toBe("하나");
  });

  it("코드 블록, 표, 빈 문단은 세지 않는다", () => {
    const tree = root(
      h2("a", "a"),
      el("pre", [el("p", [text("코드 안")])]),
      el("p", [text("  ")]),
      p("진짜"),
    );
    expect(numberParagraphs(tree).paragraphs.map((x) => x.id)).toEqual(["p-a-1"]);
  });

  it("안에 p 가 없는 목록 항목은 문단이고, 중첩 목록의 글자는 부모 항목에 섞이지 않는다", () => {
    const tree = root(
      h2("한 일", "do"),
      el("ul", [
        el("li", [text("결제 모듈"), el("ul", [el("li", [text("멱등성")])])]),
        el("li", [el("p", [text("느슨한 항목")])]),
      ]),
    );
    const { paragraphs } = numberParagraphs(tree);
    expect(paragraphs.map((x) => [x.id, x.text])).toEqual([
      ["p-do-1", "결제 모듈"],
      ["p-do-2", "멱등성"],
      ["p-do-3", "느슨한 항목"],
    ]);
  });

  it("공백은 한 칸으로 접는다", () => {
    expect(numberParagraphs(root(p("가\n  나"))).paragraphs[0].text).toBe("가 나");
  });

  it("문단 id 가 제목 id 와 겹치면 빌드를 멈춘다", () => {
    expect(() => numberParagraphs(root(p("서두"), h2("P 1", "p-1")))).toThrow(/겹칩니다/);
  });
});

describe("글을 고쳐 쓴 뒤의 id (C9K-406 결정 1, 순번 방식)", () => {
  const base = () => root(h2("배경", "배경"), p("하나"), p("둘"), h2("결정", "결정"), p("셋"));
  const ids = (tree: HastNode) => numberParagraphs(tree).paragraphs.map((x) => x.id);

  it("문단 글자만 고치면 id 는 그대로다", () => {
    const edited = root(h2("배경", "배경"), p("하나를 고침"), p("둘"), h2("결정", "결정"), p("셋"));
    expect(ids(edited)).toEqual(ids(base()));
  });

  it("섹션 안에 문단을 끼우면 그 뒤 문단의 순번이 밀리고 다른 섹션은 그대로다", () => {
    const edited = root(h2("배경", "배경"), p("하나"), p("끼움"), p("둘"), h2("결정", "결정"), p("셋"));
    expect(ids(edited)).toEqual(["p-배경-1", "p-배경-2", "p-배경-3", "p-결정-1"]);
  });

  it("제목을 고치면 그 섹션 문단의 id 가 모두 바뀌고 다른 섹션은 그대로다", () => {
    const edited = root(h2("배경 설명", "배경-설명"), p("하나"), p("둘"), h2("결정", "결정"), p("셋"));
    expect(ids(edited)).toEqual(["p-배경-설명-1", "p-배경-설명-2", "p-결정-1"]);
  });
});

describe("문단 안의 mdx 식 (C9K-472, 선택 첨부 위치 어긋남)", () => {
  const expr = (value: string): HastNode => ({ type: "mdxTextExpression", value });

  it("재현: 화면이 그리는 식의 글자를 문단 글자에 넣는다. 빼면 식 뒤의 위치가 화면과 어긋난다", () => {
    // `문단 앞 {"{"} 중괄호 {/* 주석 */} 끝` 을 mdx 가 컴파일한 hast 모양이다(@mdx-js/mdx 로 확인)
    const tree = root(el("p", [text("문단 앞 "), expr('"{"'), text(" 중괄호 "), expr("/* 주석 */"), text(" 끝")]));
    const { paragraphs } = numberParagraphs(tree);
    // 화면 글자(textContent 를 접은 것)와 같아야 브라우저가 잰 위치로 같은 글자를 자른다
    expect(paragraphs[0].text).toBe("문단 앞 { 중괄호 끝");
    const screen = "문단 앞 { 중괄호 끝";
    expect(paragraphs[0].text.indexOf("중괄호")).toBe(screen.indexOf("중괄호"));
  });

  it.each([
    ['"{"', "{"],
    ["'}'", "}"],
    ['"a\\"b"', 'a"b'],
    ["`템플릿`", "템플릿"],
    ["42", "42"],
    ["/* 주석 */", ""],
    ["// 한 줄 주석", ""],
    ['"// 주석이 아니다"', "// 주석이 아니다"],
    ["  ", ""],
  ])("빌드가 값을 아는 식 %s 은 %j 를 낸다", (source, rendered) => {
    expect(expressionText(source)).toBe(rendered);
  });

  it.each(["1+1", "props.title", "`${x}`", "fn()"])("값을 알 수 없는 식 %s 은 null 이고, 문단에 있으면 빌드를 멈춘다", (source) => {
    expect(expressionText(source)).toBeNull();
    expect(() => numberParagraphs(root(el("p", [text("앞 "), expr(source), text(" 뒤")])))).toThrow(/mdx 식/);
  });

  it("제목 안의 식도 같다. 값을 알면 섹션 제목에 넣고, 모르면 빌드를 멈춘다", () => {
    const heading = (value: string) => el("h2", [text("단계 "), expr(value)], "step");
    expect(numberParagraphs(root(heading('"1"'), p("본문"))).sections).toEqual([{ id: "step", title: "단계 1" }]);
    expect(() => numberParagraphs(root(heading("n"), p("본문")))).toThrow(/문단이나 제목 안의 mdx 식/);
  });
});
