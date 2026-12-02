import { describe, expect, it } from "vitest";
import { choosePresets, matchPresets, overlapScore, scopeForPath, type FaqEntry } from "./faq";

function entry(id: string, question: string, extra: Partial<FaqEntry> = {}): FaqEntry {
  return { id, question, scope: "all", project: null, order: 100, blocks: [], sources: [], ...extra };
}

const FAQS: FaqEntry[] = [
  entry("problem", "그동안 어떤 문제를 풀어 왔나요?", { order: 1 }),
  entry("role", "팀에서 맡은 역할은 무엇인가요?", { order: 2 }),
  entry("tech", "기술 선택의 이유는 무엇인가요?", { order: 3 }),
  entry("g-problem", "이 프로젝트에서 풀고자 한 문제는 무엇이었나요?", { scope: "project", project: "giftify", order: 1 }),
  entry("g-idem", "결제 멱등성은 어떻게 보장했나요?", { scope: "project", project: "giftify", order: 2 }),
];

describe("scopeForPath", () => {
  const postProjects = { "post-a": "giftify" };
  it("프로젝트 소개는 그 프로젝트, 글은 글이 속한 프로젝트, 나머지는 전체다", () => {
    expect(scopeForPath({ kind: "projectDetail", slug: "giftify" }, postProjects)).toEqual({ kind: "project", slug: "giftify" });
    expect(scopeForPath({ kind: "blogPost", slug: "post-a" }, postProjects)).toEqual({ kind: "project", slug: "giftify" });
    expect(scopeForPath({ kind: "blogPost", slug: "post-b" }, postProjects)).toEqual({ kind: "all" });
    expect(scopeForPath({ kind: "home" }, postProjects)).toEqual({ kind: "all" });
  });
});

describe("choosePresets", () => {
  it("범위의 프리셋을 순서대로 낸다", () => {
    expect(choosePresets(FAQS, { kind: "project", slug: "giftify" }).map((e) => e.id)).toEqual(["g-problem", "g-idem"]);
    expect(choosePresets(FAQS, { kind: "all" }).map((e) => e.id)).toEqual(["problem", "role", "tech"]);
  });

  it("그 프로젝트에 프리셋이 없으면 전체로 돌아간다", () => {
    expect(choosePresets(FAQS, { kind: "project", slug: "other" }).map((e) => e.id)).toEqual(["problem", "role", "tech"]);
  });

  it("이미 물은 질문은 빼고, 다 물었으면 전체 범위로 돌아간다", () => {
    const scope = { kind: "project", slug: "giftify" } as const;
    expect(choosePresets(FAQS, scope, new Set(["g-problem"])).map((e) => e.id)).toEqual(["g-idem"]);
    expect(choosePresets(FAQS, scope, new Set(["g-problem", "g-idem"])).map((e) => e.id)).toEqual(["problem", "role", "tech"]);
  });

  it("개수 상한을 지킨다", () => {
    expect(choosePresets(FAQS, { kind: "all" }, new Set(), 2)).toHaveLength(2);
  });
});

describe("matchPresets (글자 비교만 쓴다)", () => {
  it("입력과 글자가 겹치는 질문을 가까운 순으로 찾는다", () => {
    expect(matchPresets("기술 선택 이유", FAQS)[0]?.id).toBe("tech");
    expect(matchPresets("멱등성 보장", FAQS)[0]?.id).toBe("g-idem");
  });

  it("질문의 앞부분만 쳐도 찾는다", () => {
    expect(matchPresets("팀에서 맡은", FAQS)[0]?.id).toBe("role");
  });

  it("겹치지 않으면 비운다", () => {
    expect(matchPresets("날씨", FAQS)).toEqual([]);
    expect(matchPresets("k3s", FAQS)).toEqual([]);
  });

  it("한 글자 입력이나 공백은 비운다", () => {
    expect(matchPresets("기", FAQS)).toEqual([]);
    expect(matchPresets("   ", FAQS)).toEqual([]);
  });

  it("개수 상한을 지킨다", () => {
    expect(matchPresets("무엇인가요", FAQS, 1).length).toBeLessThanOrEqual(1);
  });
});

describe("overlapScore", () => {
  it("같은 글자는 1, 전혀 다르면 0 이다", () => {
    expect(overlapScore("기술 선택", "기술 선택")).toBe(1);
    expect(overlapScore("abc", "xyz")).toBe(0);
  });
});
