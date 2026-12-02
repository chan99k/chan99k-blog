import { describe, expect, it } from "vitest";
import { choosePresets, FAQ_PAYLOAD_VERSION, matchPresets, overlapScore, parseFaqPayload, scopeForPath, type FaqEntry } from "./faq";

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

describe("parseFaqPayload (받은 JSON 의 판과 모양을 믿지 않는다)", () => {
  const good = entry("a", "질문 하나입니다", {
    blocks: [[{ t: "text", v: "답" }, { t: "cite", n: 1 }]],
    sources: [
      { n: 1, kind: "post", title: "t", url: "/blog/x#p-1", pid: "p-1", sectionId: "", sectionTitle: "", paragraphs: [{ id: "p-1", text: "글" }] },
    ],
  });
  const payload = (extra: Record<string, unknown> = {}) => ({ v: FAQ_PAYLOAD_VERSION, faqs: [good], postProjects: { x: "giftify" }, ...extra });

  it("맞는 모양은 그대로 돌려준다", () => {
    expect(parseFaqPayload(payload())).toEqual({ v: FAQ_PAYLOAD_VERSION, faqs: [good], postProjects: { x: "giftify" } });
  });

  it("판이 다르거나 없으면 null 이다", () => {
    expect(parseFaqPayload(payload({ v: 2 }))).toBeNull();
    expect(parseFaqPayload({ faqs: [good], postProjects: {} })).toBeNull();
  });

  it("객체가 아니거나 faqs 가 배열이 아니면 null 이다", () => {
    for (const bad of [null, "x", 3, [], { v: FAQ_PAYLOAD_VERSION, faqs: "x", postProjects: {} }]) {
      expect(parseFaqPayload(bad)).toBeNull();
    }
  });

  it("모양이 틀린 항목은 건너뛰고 나머지는 쓴다", () => {
    const broken = [
      { id: "no-blocks", question: "q", scope: "all", project: null, order: 1, sources: [] },
      { id: "bad-inline", question: "q", scope: "all", project: null, order: 1, blocks: [[{ t: "x" }]], sources: [] },
      { id: "bad-scope", question: "q", scope: "zzz", project: null, order: 1, blocks: [], sources: [] },
      { id: "bad-source", question: "q", scope: "all", project: null, order: 1, blocks: [], sources: [{ n: "1" }] },
      null,
      "x",
    ];
    const parsed = parseFaqPayload(payload({ faqs: [...broken, good] }));
    expect(parsed?.faqs.map((f) => f.id)).toEqual(["a"]);
  });

  it("번호 칩이 없는 출처를 가리키는 항목은 건너뛴다", () => {
    const dangling = { ...good, id: "dangling", blocks: [[{ t: "text", v: "답" }, { t: "cite", n: 2 }]] };
    const noSources = { ...good, id: "no-sources", sources: [] };
    expect(parseFaqPayload(payload({ faqs: [dangling, noSources, good] }))?.faqs.map((f) => f.id)).toEqual(["a"]);
  });

  it("postProjects 가 틀리면 빈 대응으로 둔다", () => {
    expect(parseFaqPayload(payload({ postProjects: "x" }))?.postProjects).toEqual({});
    expect(parseFaqPayload(payload({ postProjects: { a: 1, b: "p" } }))?.postProjects).toEqual({ b: "p" });
  });
});
