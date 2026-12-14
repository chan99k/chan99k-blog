import { describe, expect, it } from "vitest";
import { resolveFaqs, type FaqInput, type SourceDoc } from "./faqBuild";

/** velite 처럼 문단마다 origin 을 푼다. 문단을 직접 넘긴 픽스처도 같은 규칙으로 채운다 */
function doc(
  partial: Omit<Partial<SourceDoc>, "paragraphs"> &
    Pick<SourceDoc, "slug"> & { paragraphs?: { id: string; section: string; text: string }[] },
): SourceDoc {
  const permalink = partial.permalink ?? `/blog/${partial.slug}`;
  const paragraphs = partial.paragraphs ?? [
    { id: "p-1", section: "", text: "서두 문단" },
    { id: "p-배경-1", section: "배경", text: "배경 첫 문단" },
    { id: "p-배경-2", section: "배경", text: "배경 둘째 문단" },
    { id: "p-결정-1", section: "결정", text: "결정 문단" },
  ];
  return {
    kind: "post",
    title: `제목 ${partial.slug}`,
    published: true,
    updatedAt: "2026-11-01",
    sections: [
      { id: "배경", title: "배경" },
      { id: "결정", title: "결정" },
    ],
    ...partial,
    permalink,
    paragraphs: paragraphs.map((p) => ({ ...p, origin: { url: `${permalink}#${p.id}`, where: "site" as const } })),
  };
}

function faq(partial: Partial<FaqInput> = {}): FaqInput {
  return {
    slug: "q1",
    question: "풀고자 한 문제는?",
    scope: "all",
    project: undefined,
    status: "published",
    updatedAt: "2026-12-01",
    raw: "답입니다.",
    ...partial,
  };
}

const DOCS = [
  doc({ slug: "idempotency" }),
  doc({ slug: "draft-post", published: false }),
  doc({ kind: "project", slug: "giftify", permalink: "/projects/giftify", title: "Giftify" }),
];

describe("resolveFaqs: 출처 해석", () => {
  it("글의 문단 id 링크를 번호 칩과 출처로 바꾼다", () => {
    const { resolved } = resolveFaqs(
      [faq({ raw: "멱등성은 [하이브리드 전략](/blog/idempotency#p-결정-1)으로 풀었다." })],
      DOCS,
    );
    expect(resolved[0].blocks).toEqual([
      [
        { t: "text", v: "멱등성은 하이브리드 전략" },
        { t: "cite", n: 1 },
        { t: "text", v: "으로 풀었다." },
      ],
    ]);
    expect(resolved[0].sources).toEqual([
      {
        n: 1,
        kind: "post",
        title: "제목 idempotency",
        url: "/blog/idempotency#p-결정-1",
        origin: { url: "/blog/idempotency#p-결정-1", where: "site" },
        pid: "p-결정-1",
        sectionId: "결정",
        sectionTitle: "결정",
        paragraphs: [{ id: "p-결정-1", text: "결정 문단" }],
      },
    ]);
  });

  it("출처 주소는 문단의 origin 을 옮긴 값이다. permalink 로 주소를 만들지 않는다", () => {
    const base = doc({ slug: "moved" });
    const origin = { url: "/elsewhere#p-결정-1", where: "site" as const };
    const moved = { ...base, paragraphs: base.paragraphs.map((p) => (p.id === "p-결정-1" ? { ...p, origin } : p)) };
    const { resolved } = resolveFaqs([faq({ raw: "[결정](/blog/moved#p-결정-1)" })], [moved]);
    expect(resolved[0].sources[0]).toMatchObject({ url: origin.url, origin });
  });

  it("섹션 링크는 그 섹션의 첫 문단을 가리키고, 출처에는 섹션의 문단이 모두 실린다", () => {
    const { resolved } = resolveFaqs([faq({ raw: "[배경](/blog/idempotency#배경)을 본다." })], DOCS);
    expect(resolved[0].sources[0].pid).toBe("p-배경-1");
    expect(resolved[0].sources[0].paragraphs.map((p) => p.id)).toEqual(["p-배경-1", "p-배경-2"]);
  });

  it("인코딩된 앵커와 프로젝트 소개 링크를 푼다", () => {
    const { resolved } = resolveFaqs(
      [faq({ raw: "[소개](/projects/giftify#p-%EB%B0%B0%EA%B2%BD-2)" })],
      DOCS,
    );
    expect(resolved[0].sources[0]).toMatchObject({ kind: "project", pid: "p-배경-2", url: "/projects/giftify#p-배경-2" });
  });

  it("같은 문단은 같은 번호를 쓰고, 번호는 처음 나온 순서다", () => {
    const raw = "[a](/blog/idempotency#p-결정-1) 그리고 [b](/blog/idempotency#p-배경-1) 그리고 [c](/blog/idempotency#p-결정-1)";
    const { resolved } = resolveFaqs([faq({ raw })], DOCS);
    const cites = resolved[0].blocks[0].filter((x) => x.t === "cite");
    expect(cites).toEqual([
      { t: "cite", n: 1 },
      { t: "cite", n: 2 },
      { t: "cite", n: 1 },
    ]);
    expect(resolved[0].sources.map((s) => s.pid)).toEqual(["p-결정-1", "p-배경-1"]);
  });

  it("빈 줄로 문단을 나누고, 강조와 코드 표시는 글자만 남긴다", () => {
    const { resolved } = resolveFaqs([faq({ raw: "**첫** 문단\n이어서\n\n`둘째` 문단" })], DOCS);
    expect(resolved[0].blocks).toEqual([[{ t: "text", v: "첫 문단 이어서" }], [{ t: "text", v: "둘째 문단" }]]);
  });

  it("외부 링크는 출처가 아니라 글자로 남는다", () => {
    const { resolved } = resolveFaqs([faq({ raw: "[공식 문서](https://example.com/a)를 봤다." })], DOCS);
    expect(resolved[0].sources).toEqual([]);
    expect(resolved[0].blocks[0]).toEqual([{ t: "text", v: "공식 문서를 봤다." }]);
  });

  it("출처 없는 답도 된다(직접 쓴 답변 표시만 붙는다)", () => {
    const { resolved } = resolveFaqs([faq()], DOCS);
    expect(resolved[0].sources).toEqual([]);
    expect(resolved[0].answerText).toBe("답입니다.");
  });
});

describe("resolveFaqs: 발행된 FAQ 의 출처 검사는 빌드를 멈춘다", () => {
  const run = (raw: string, extra: Partial<FaqInput> = {}) => () => resolveFaqs([faq({ raw, ...extra })], DOCS);

  it("발행 전 글을 가리키면 실패한다", () => {
    expect(run("[x](/blog/draft-post#p-1)")).toThrow(/발행되지 않은/);
  });

  it("없는 글을 가리키면 실패한다", () => {
    expect(run("[x](/blog/nope#p-1)")).toThrow(/찾을 수 없/);
  });

  it("앵커가 없으면 실패한다", () => {
    expect(run("[x](/blog/idempotency)")).toThrow(/문단 id 나 섹션 id/);
  });

  it("없는 문단이나 섹션이면 실패하고 있는 것을 알려 준다", () => {
    expect(run("[x](/blog/idempotency#p-결정-9)")).toThrow(/p-결정-1/);
  });

  it("문단이 없는 섹션을 가리키면 그렇게 알린다(없는 앵커와 다른 문구)", () => {
    const docs = [doc({ slug: "empty", sections: [{ id: "상위", title: "상위" }, { id: "하위", title: "하위" }], paragraphs: [{ id: "p-하위-1", section: "하위", text: "글" }] })];
    const attempt = () => resolveFaqs([faq({ raw: "[x](/blog/empty#상위)" })], docs);
    expect(attempt).toThrow(/문단이 없는 섹션/);
    expect(attempt).not.toThrow(/해당하는 문단이나 섹션이 없습니다/);
  });

  it("실패 메시지에 FAQ 파일을 적는다", () => {
    expect(run("[x](/blog/nope#p-1)", { slug: "my-faq" })).toThrow(/my-faq/);
  });

  it("범위가 프로젝트인데 프로젝트가 없거나 모르는 값이면 실패한다", () => {
    expect(run("답", { scope: "project", project: undefined })).toThrow(/project/);
    expect(run("답", { scope: "project", project: "nope" })).toThrow(/nope/);
  });

  it("여러 오류를 한 번에 모아 알린다", () => {
    expect(run("[a](/blog/nope#p-1) [b](/blog/draft-post#p-1)")).toThrow(/nope[\s\S]*draft-post/);
  });
});

describe("resolveFaqs: draft FAQ", () => {
  it("draft 는 발행 전 글을 가리켜도 실패하지 않고 경고만 한다", () => {
    const { resolved, warnings } = resolveFaqs(
      [faq({ status: "draft", raw: "[x](/blog/draft-post#p-1) [y](/blog/nope#p-1)" })],
      DOCS,
    );
    expect(resolved[0].sources.map((s) => s.pid)).toEqual(["p-1"]);
    expect(warnings.join("\n")).toMatch(/nope/);
  });
});

describe("resolveFaqs: 답보다 나중에 고친 글", () => {
  it("글이 FAQ 의 updatedAt 보다 나중에 고쳐졌으면 경고한다(실패하지 않는다)", () => {
    const docs = [doc({ slug: "idempotency", updatedAt: "2026-12-02" })];
    const { warnings } = resolveFaqs([faq({ raw: "[x](/blog/idempotency#p-1)" })], docs);
    expect(warnings.join("\n")).toMatch(/idempotency.*나중에 고쳐/);
  });

  it("그렇지 않으면 경고가 없다", () => {
    const { warnings } = resolveFaqs([faq({ raw: "[x](/blog/idempotency#p-1)" })], DOCS);
    expect(warnings).toEqual([]);
  });
});
