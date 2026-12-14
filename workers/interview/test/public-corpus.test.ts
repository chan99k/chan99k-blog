import { describe, expect, it } from "vitest";
import { BUNDLE_TOKEN_LIMIT } from "../src/domain/chat/ChatLimits";
import {
  BUNDLE_KEY,
  PUBLIC_CORPUS_VERSION,
  docKey,
  parseBundle,
  parseDoc,
  type PublicBundle,
  type PublicDoc,
} from "../src/domain/chat/PublicCorpus";
import { buildPublicCorpus, type PublicCorpusInput } from "../src/domain/chat/PublicCorpusBuild";
import { RETRY_DOC } from "./fixtures/chat";

const withParagraph = (p: Record<string, unknown>) => ({ ...RETRY_DOC, paragraphs: [p] });

describe("parseDoc: 문단의 원본 위치(origin)", () => {
  it("판은 1 그대로다. origin 은 더하기만 하는 변경이다", () => {
    expect(PUBLIC_CORPUS_VERSION).toBe(1);
  });

  it("origin 이 없는 문단은 원본 없음으로 받는다(이 필드 전에 올린 자료)", () => {
    const doc = parseDoc(withParagraph({ id: "p1", section: "", text: "글" }));
    expect(doc?.paragraphs[0].origin).toBeUndefined();
  });

  it("모양이 맞는 origin 은 그대로 받는다", () => {
    const origin = { url: "https://github.com/o/r/pull/1", where: "github", capturedAt: "2026-12-14" };
    expect(parseDoc(withParagraph({ id: "p1", section: "", text: "글", origin }))?.paragraphs[0].origin).toEqual(origin);
    const site = { url: "/blog/retry#p1", where: "site" };
    expect(parseDoc(withParagraph({ id: "p1", section: "", text: "글", origin: site }))?.paragraphs[0].origin).toEqual(site);
  });

  it("모양이 틀린 origin 이 있으면 문서를 받지 않는다", () => {
    const bad = [
      { url: "/blog/retry#p1", where: "ftp" },
      { url: 1, where: "site" },
      { where: "site" },
      { url: "/blog/retry#p1", where: "site", capturedAt: 20261214 },
      "/blog/retry#p1",
    ];
    for (const origin of bad) {
      expect(parseDoc(withParagraph({ id: "p1", section: "", text: "글", origin }))).toBeNull();
    }
  });
});

/** velite 산출물 모양의 픽스처. draft 쪽 글자에는 모두 "초안" 을 넣어 묶음에 새어 들어갔는지 한 번에 찾는다 */
const doc = (slug: string, status: string, extra: Record<string, unknown> = {}) => ({
  slug,
  status,
  title: `${status === "published" ? "발행" : "초안"} 제목 ${slug}`,
  summary: `${status === "published" ? "발행" : "초안"} 요약`,
  permalink: `/blog/${slug}`,
  sections: [{ id: "intro", title: status === "published" ? "들어가며" : "초안 섹션" }],
  paragraphs: [
    {
      id: "p-intro-1",
      section: "intro",
      text: status === "published" ? "발행 문단" : "초안 문단",
      origin: { url: `/blog/${slug}#p-intro-1`, where: "site" as const },
    },
  ],
  ...extra,
});

const input: PublicCorpusInput = {
  posts: [doc("pub", "published", { project: "giftify" }), doc("dra", "draft"), doc("pre", "preview")],
  projects: [
    { ...doc("giftify", "published"), permalink: "/projects/giftify" },
    { ...doc("secret", "draft"), draft: true, permalink: "/projects/secret" },
  ],
  faqs: [
    { slug: "fp", status: "published", question: "발행 질문?", answerText: "발행 답", chip: true, order: 1 },
    { slug: "fd", status: "draft", question: "초안 질문?", answerText: "초안 답", chip: true, order: 2 },
  ],
  expressions: [
    { slug: "ep", status: "published", raw: "\n발행 표현\n", approvedAt: "2026-12-01" },
    { slug: "ed", status: "draft", raw: "\n초안 표현\n", approvedAt: "2026-12-02" },
  ],
};

describe("buildPublicCorpus: 채팅의 공개 자료 (C9K-432 끝 기준: draft 자료가 모델 묶음에 없다)", () => {
  const corpus = buildPublicCorpus(input);
  const bodies = JSON.stringify(corpus.entries);
  const bundle = corpus.entries[0].value as PublicBundle;

  it("어디에도 draft 와 preview 의 글자가 없다", () => {
    expect(bodies).not.toContain("초안");
  });

  it("키는 묶음 하나와 발행된 문서마다 하나다", () => {
    expect(corpus.entries.map((e) => e.key)).toEqual([BUNDLE_KEY, "public:doc:project:giftify", "public:doc:post:pub"]);
  });

  it("묶음은 발행된 FAQ, 승인 표현, 글과 프로젝트 목록을 담고 토큰 수를 잰다", () => {
    expect(bundle.v).toBe(1);
    expect(bundle.faqs.map((f) => f.slug)).toEqual(["fp"]);
    expect(bundle.expressions).toEqual([{ slug: "ep", text: "발행 표현", approvedAt: "2026-12-01" }]);
    expect(bundle.docs.map((d) => `${d.kind}:${d.slug}`)).toEqual(["project:giftify", "post:pub"]);
    expect(bundle.docs[1].project).toBe("giftify");
    expect(bundle.tokens).toBe(corpus.tokens);
    expect(corpus.tokens).toBeGreaterThan(0);
  });

  it("묶음에는 글의 문단 본문과 섹션 목록이 없다(도구로 가져온다)", () => {
    const bundleText = JSON.stringify(bundle);
    expect(bundleText).not.toContain("발행 문단");
    expect(bundleText).not.toContain("들어가며");
    expect(JSON.stringify(corpus.entries[2].value)).toContain("발행 문단");
  });

  it("발행되지 않은 프로젝트를 가리키는 글은 프로젝트 연결을 빼고 담는다", () => {
    const c = buildPublicCorpus({ posts: [doc("x", "published", { project: "secret" })], projects: input.projects });
    expect((c.entries[0].value as PublicBundle).docs.find((d) => d.slug === "x")?.project).toBeUndefined();
  });

  it("문단의 origin 은 받은 값 그대로 옮긴다. 없는 문단에는 만들어 넣지 않는다", () => {
    expect((corpus.entries[2].value as PublicDoc).paragraphs[0].origin).toEqual({ url: "/blog/pub#p-intro-1", where: "site" });
    const bare = doc("bare", "published", { paragraphs: [{ id: "p1", section: "", text: "글" }] });
    const c = buildPublicCorpus({ posts: [bare] });
    expect((c.entries[1].value as PublicDoc).paragraphs[0]).toEqual({ id: "p1", section: "", text: "글" });
  });

  it("묶음이 상한을 넘으면 던진다(빌드를 멈춘다)", () => {
    const big = [{ slug: "big", status: "published", question: "큰 질문?", answerText: "가".repeat(BUNDLE_TOKEN_LIMIT + 1) }];
    expect(() => buildPublicCorpus({ posts: [], faqs: big })).toThrow(/상한/);
  });

  it("왕복: 모든 값을 워커의 파서가 다시 읽고, 문서의 키는 docKey 로 다시 만든 키와 같다", () => {
    const roundTrip = JSON.parse(JSON.stringify(corpus.entries)) as typeof corpus.entries;
    for (const { key, value } of roundTrip) {
      if (key === BUNDLE_KEY) {
        expect(parseBundle(value)).toEqual(value);
      } else {
        const parsed = parseDoc(value);
        expect(parsed).toEqual(value);
        expect(docKey(parsed!)).toBe(key);
      }
    }
  });
});
