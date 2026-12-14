import { describe, expect, it } from "vitest";
import { PUBLIC_CORPUS_VERSION, parseDoc } from "../src/domain/chat/PublicCorpus";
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
