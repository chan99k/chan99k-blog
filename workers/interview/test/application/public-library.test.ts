import { describe, expect, it } from "vitest";
import { openPublicLibrary } from "../../src/application/PublicLibrary";
import type { PublicCorpus } from "../../src/application/ports";
import type { PublicBundle } from "../../src/domain/chat/PublicCorpus";
import { BUNDLE, RETRY_DOC } from "../fixtures/chat";

/** 저장소에는 묶음 목록에 없는 문서(발행을 내렸는데 지우기 전인 글을 흉내 낸 것)도 있다 */
function corpusOf(bundle: PublicBundle | null) {
  const reads: string[] = [];
  const corpus: PublicCorpus = {
    bundle: async () => bundle,
    doc: async (ref) => {
      reads.push(`${ref.kind}:${ref.slug}`);
      if (ref.kind !== "post") return null;
      if (ref.slug === "retry") return RETRY_DOC;
      if (ref.slug === "mismatch") return { ...RETRY_DOC, slug: "other" };
      return { ...RETRY_DOC, slug: ref.slug, title: "초안 글" };
    },
  };
  return { corpus, reads };
}

describe("공개 자료 (PublicLibrary, 설계 초안 6절 후보 5)", () => {
  it("묶음이 없으면 열지 않는다", async () => {
    expect(await openPublicLibrary(corpusOf(null).corpus)).toBeNull();
  });

  it("묶음 목록에 있는 문서를 연다", async () => {
    const library = await openPublicLibrary(corpusOf(BUNDLE).corpus);
    expect(library?.bundle).toBe(BUNDLE);
    expect(await library?.open({ kind: "post", slug: "retry" })).toBe(RETRY_DOC);
  });

  it("목록에 없는 문서는 저장소에 있어도 읽지 않고 null 이다", async () => {
    const { corpus, reads } = corpusOf(BUNDLE);
    const library = await openPublicLibrary(corpus);
    expect(await library?.open({ kind: "post", slug: "draft-post" })).toBeNull();
    expect(await library?.open({ kind: "project", slug: "retry" })).toBeNull();
    expect(reads).toEqual([]);
  });

  it("목록에는 있지만 저장소의 본문이 다른 문서를 가리키면 null 이다", async () => {
    const bundle = { ...BUNDLE, docs: [...BUNDLE.docs, { ...BUNDLE.docs[0], slug: "mismatch" }] };
    const library = await openPublicLibrary(corpusOf(bundle).corpus);
    expect(await library?.open({ kind: "post", slug: "mismatch" })).toBeNull();
  });

  it("한 턴 안에서 같은 문서는 저장소에서 한 번만 읽는다", async () => {
    const { corpus, reads } = corpusOf(BUNDLE);
    const library = await openPublicLibrary(corpus);
    await Promise.all([library?.open({ kind: "post", slug: "retry" }), library?.open({ kind: "post", slug: "retry" })]);
    expect(reads).toEqual(["post:retry"]);
  });
});
