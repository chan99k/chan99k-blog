import { describe, expect, it } from "vitest";
import { buildFaqPayload, type FaqRecord } from "./faqPayload";

function rec(slug: string, extra: Partial<FaqRecord> = {}): FaqRecord {
  return {
    slug,
    question: `질문 ${slug}`,
    scope: "all",
    project: undefined,
    chip: true,
    order: 1,
    status: "published",
    blocks: [[{ t: "text", v: `답 ${slug}` }]],
    sources: [],
    ...extra,
  };
}

const posts = [
  { slug: "pub", status: "published", project: "giftify" },
  { slug: "dra", status: "draft", project: "giftify" },
  { slug: "solo", status: "published", project: undefined },
];

describe("buildFaqPayload (공개 경계는 status: published 하나)", () => {
  it("draft 인 FAQ 는 빌드 산출물에 실리지 않는다", () => {
    const payload = buildFaqPayload([rec("a"), rec("b", { status: "draft" })], posts, false);
    expect(payload.faqs.map((f) => f.id)).toEqual(["a"]);
    expect(JSON.stringify(payload)).not.toContain("질문 b");
    expect(JSON.stringify(payload)).not.toContain("답 b");
  });

  it("개발 서버 미리보기에서는 draft 도 싣는다", () => {
    expect(buildFaqPayload([rec("b", { status: "draft" })], posts, true).faqs.map((f) => f.id)).toEqual(["b"]);
  });

  it("칩을 끈 FAQ 는 싣지 않는다", () => {
    expect(buildFaqPayload([rec("a", { chip: false })], posts, false).faqs).toEqual([]);
  });

  it("화면에 필요한 필드만 싣고 상태와 원문은 싣지 않는다", () => {
    const [entry] = buildFaqPayload([rec("a")], posts, false).faqs;
    expect(Object.keys(entry).sort()).toEqual(["blocks", "id", "order", "project", "question", "scope", "sources"]);
  });

  it("판 번호를 싣는다", () => {
    expect(buildFaqPayload([], posts, false).v).toBe(1);
  });

  it("발행된 글만 프로젝트 대응에 실린다(draft 글의 slug 가 새지 않는다)", () => {
    const payload = buildFaqPayload([], posts, false);
    expect(payload.postProjects).toEqual({ pub: "giftify" });
  });

  it("order 가 같으면 slug 순으로 안정적으로 정렬한다", () => {
    const payload = buildFaqPayload([rec("b"), rec("a"), rec("c", { order: 0 })], posts, false);
    expect(payload.faqs.map((f) => f.id)).toEqual(["c", "a", "b"]);
  });
});
