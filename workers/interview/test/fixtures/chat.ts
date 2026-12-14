import type { PublicBundle, PublicDoc } from "../../src/domain/chat/PublicCorpus";

/** 채팅 테스트가 함께 쓰는 공개 자료 픽스처. 실제 콘텐츠가 아니다 */
export const BUNDLE: PublicBundle = {
  v: 1,
  tokens: 100,
  docs: [
    { kind: "project", slug: "giftify", title: "Giftify", summary: "선물 결제", permalink: "/projects/giftify" },
    {
      kind: "post",
      slug: "retry",
      title: "결제 재시도",
      summary: "멱등 키",
      permalink: "/blog/retry",
      project: "giftify",
    },
  ],
  faqs: [
    { slug: "role", question: "무슨 역할이었나요?", answerText: "백엔드를 맡았다.", chip: true, order: 1 },
    { slug: "hidden", question: "근거로만 쓰는 질문", answerText: "칩이 아니다.", chip: false, order: 2 },
  ],
  expressions: [{ slug: "e1", text: "장애가 나면 먼저 범위를 줄인다.", approvedAt: "2026-12-01" }],
  about: [],
};

export const RETRY_DOC: PublicDoc = {
  v: 1,
  kind: "post",
  slug: "retry",
  title: "결제 재시도",
  permalink: "/blog/retry",
  sections: [{ id: "why", title: "왜" }],
  paragraphs: [
    {
      id: "p-why-1",
      section: "why",
      text: "재시도가 중복 결제를 3건 만들었다.",
      origin: { url: "/blog/retry#p-why-1", where: "site" },
    },
    {
      id: "p-why-2",
      section: "why",
      text: "멱등 키로 1,200건을 막았다.",
      origin: { url: "/blog/retry#p-why-2", where: "site" },
    },
  ],
};

