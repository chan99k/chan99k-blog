import { describe, expect, it } from "vitest";
import type { Expression } from "../src/domain/interview/Expression";
import { faqDraftFromExpression } from "../src/domain/interview/FaqDraft";

const EXPRESSION: Expression = {
  ref: "11111111-1111-4111-8111-111111111111:c1",
  approvedAt: "2026-12-03",
  status: "published",
  text: "  덤프로 원인을 찾았습니다.\n\n캐시 크기를 줄였습니다.  ",
};

describe("승인한 표현을 FAQ 파일로 (C9K-436)", () => {
  it("draft FAQ 파일을 만들고 표현 문단을 본문으로 옮긴다", () => {
    const result = faqDraftFromExpression(EXPRESSION, { slug: " gc-pause ", question: " GC 멈춤은 어떻게 풀었나요? " }, "2026-12-14");
    expect(result).toEqual({
      ok: true,
      slug: "gc-pause",
      body: [
        "---",
        'question: "GC 멈춤은 어떻게 풀었나요?"',
        "scope: all",
        "chip: false",
        "status: draft",
        "updatedAt: 2026-12-14",
        "---",
        "",
        "덤프로 원인을 찾았습니다.\n\n캐시 크기를 줄였습니다.",
        "",
      ].join("\n"),
    });
  });

  it("표현이 draft 여도 새 FAQ 는 늘 draft 다", () => {
    const result = faqDraftFromExpression({ ...EXPRESSION, status: "draft" }, { slug: "a", question: "q" }, "2026-12-14");
    expect(result.ok && result.body).toContain("status: draft");
  });

  it("따옴표와 역슬래시가 든 질문은 YAML 큰따옴표 문자열로 안전하게 쓴다", () => {
    const question = '\'s "hi" \\ ok: # 한글';
    const result = faqDraftFromExpression(EXPRESSION, { slug: "a", question }, "2026-12-14");
    const line = (result.ok ? result.body : "").split("\n").find((l) => l.startsWith("question: ")) ?? "";
    // JSON 문자열은 YAML 큰따옴표 문자열이기도 하다. 같은 규칙으로 풀면 원래 질문이 나와야 한다
    expect(JSON.parse(line.slice("question: ".length))).toBe(question);
  });

  it.each(["", "../etc", "Gc", "a_b", "a--b", "-a", "a/b", "a".repeat(81)])("slug '%s' 는 받지 않는다", (slug) => {
    expect(faqDraftFromExpression(EXPRESSION, { slug, question: "q" }, "2026-12-14")).toEqual({ ok: false, reason: "slug" });
  });

  it.each(["", "   ", "두 줄\n질문", "탭\t질문", "줄\u2028구분", "짝\uD800없음", "가".repeat(201)])("질문 %j 는 받지 않는다", (question) => {
    expect(faqDraftFromExpression(EXPRESSION, { slug: "a", question }, "2026-12-14")).toEqual({ ok: false, reason: "question" });
  });

  it("200자 질문과 이모지(짝 맞는 서로게이트) 질문은 받는다", () => {
    expect(faqDraftFromExpression(EXPRESSION, { slug: "a", question: "가".repeat(200) }, "2026-12-14").ok).toBe(true);
    expect(faqDraftFromExpression(EXPRESSION, { slug: "a", question: "어땠나요 🙂" }, "2026-12-14").ok).toBe(true);
  });

  it("표현 문단이 비었으면 만들지 않는다", () => {
    expect(faqDraftFromExpression({ ...EXPRESSION, text: "  " }, { slug: "a", question: "q" }, "2026-12-14")).toEqual({
      ok: false,
      reason: "empty-expression",
    });
  });
});
