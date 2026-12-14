import { describe, expect, it } from "vitest";
import type { ChatAnswer } from "../src/domain/chat/ChatAnswer";
import type { ChatSource } from "../src/domain/chat/Citation";
import {
  DEFAULT_THRESHOLDS,
  agreement,
  bandOf,
  claimsOf,
  judge,
  parseJudgeReply,
  renderJudgeInput,
  summarize,
  topLabel,
  type ClaimResult,
} from "../src/domain/chat/SupportCheck";

const source = (n: number, pid: string, paragraphs: { id: string; text: string }[]): ChatSource => ({
  n,
  kind: "post",
  title: "결제 재시도",
  url: `/blog/retry#${pid}`,
  pid,
  sectionId: "why",
  sectionTitle: "왜",
  paragraphs,
});

const PARAS = [
  { id: "p1", text: "재시도가 중복 결제를 3건 만들었다." },
  { id: "p2", text: "멱등 키로 중복을 막았다." },
];

const answerOf = (blocks: ChatAnswer["parts"][number] & { kind: "text" }): ChatAnswer => ({
  v: 1,
  answered: true,
  parts: [blocks, { kind: "sources", sources: [source(1, "p1", PARAS), source(2, "p2", PARAS)] }],
});

describe("claimsOf", () => {
  it("인용은 그 표시가 나온 문장에 붙고, 마침표 앞뒤 어느 쪽이어도 같은 문장이다", () => {
    const answer = answerOf({
      kind: "text",
      blocks: [
        [
          { t: "text", v: "중복 결제가 3건 났습니다 " },
          { t: "cite", n: 1 },
          { t: "text", v: ". 멱등 키로 막았습니다." },
          { t: "cite", n: 2 },
          { t: "text", v: " 팀은 만족했습니다." },
        ],
      ],
    });
    const { claims, uncited } = claimsOf(answer);
    expect(claims.map((c) => [c.sentence, c.pid])).toEqual([
      ["중복 결제가 3건 났습니다.", "p1"],
      ["멱등 키로 막았습니다.", "p2"],
    ]);
    expect(claims[0].cited).toBe("재시도가 중복 결제를 3건 만들었다.");
    expect(claims[0].context).toEqual(PARAS);
    expect(uncited).toEqual(["팀은 만족했습니다."]);
  });

  it("한 문장이 두 출처를 인용하면 쌍이 둘이다", () => {
    const answer = answerOf({
      kind: "text",
      blocks: [[{ t: "text", v: "중복이 나서 멱등 키를 썼습니다 " }, { t: "cite", n: 1 }, { t: "cite", n: 2 }, { t: "text", v: "." }]],
    });
    expect(claimsOf(answer).claims.map((c) => c.pid)).toEqual(["p1", "p2"]);
  });

  it("답하지 못한 답은 쌍이 없다", () => {
    expect(claimsOf({ v: 1, answered: false, parts: [] })).toEqual({ answered: false, claims: [], uncited: [] });
  });

  it("출처 목록에 없는 번호는 인용으로 치지 않는다", () => {
    const answer = answerOf({ kind: "text", blocks: [[{ t: "text", v: "근거 없는 말" }, { t: "cite", n: 9 }]] });
    const { claims, uncited } = claimsOf(answer);
    expect(claims).toEqual([]);
    expect(uncited).toEqual(["근거 없는 말"]);
  });
});

describe("renderJudgeInput", () => {
  it("인용한 문단을 섹션 맥락 안에서 표시한다", () => {
    const answer = answerOf({ kind: "text", blocks: [[{ t: "text", v: "막았다" }, { t: "cite", n: 2 }]] });
    const text = renderJudgeInput(claimsOf(answer).claims[0]);
    expect(text).toContain("<sentence>막았다</sentence>");
    expect(text).toContain(">>> 멱등 키로 중복을 막았다. <<< (인용한 문단)");
    expect(text).toContain("재시도가 중복 결제를 3건 만들었다.");
  });
});

describe("parseJudgeReply", () => {
  it("앞뒤 말이 있어도 JSON 한 덩어리를 읽고 합을 1 로 맞춘다", () => {
    const p = parseJudgeReply('판정: {"supports":0.6,"contradicts":0.2,"unsupported":0.4} 끝');
    expect(p).not.toBeNull();
    expect(p!.supports).toBeCloseTo(0.5);
    expect(p!.contradicts + p!.supports + p!.unsupported).toBeCloseTo(1);
  });

  it.each([
    ["JSON 없음", "supports"],
    ["깨진 JSON", '{"supports":0.6,'],
    ["값 빠짐", '{"supports":0.6,"contradicts":0.4}'],
    ["범위 밖", '{"supports":1.6,"contradicts":0,"unsupported":0}'],
    ["모두 0", '{"supports":0,"contradicts":0,"unsupported":0}'],
    ["문자열 값", '{"supports":"0.6","contradicts":0.2,"unsupported":0.2}'],
  ])("%s 이면 null", (_, text) => {
    expect(parseJudgeReply(text)).toBeNull();
  });
});

describe("구간", () => {
  const probs = (supports: number) => ({ supports, contradicts: (1 - supports) / 2, unsupported: (1 - supports) / 2 });

  it("경계값은 자동 판정 쪽에 든다", () => {
    expect(bandOf(probs(0.8))).toBe("accept");
    expect(bandOf(probs(0.79))).toBe("defer");
    expect(bandOf(probs(0.21))).toBe("defer");
    expect(bandOf(probs(0.2))).toBe("reject");
  });

  it("임계값이 뒤집히면 던진다", () => {
    expect(() => bandOf(probs(0.5), { accept: 0.3, reject: 0.3 })).toThrow();
  });

  it("판정기 답을 읽지 못하면 사람에게 간다", () => {
    expect(judge(null)).toEqual({ probs: null, label: null, band: "defer" });
  });

  it("최고 판정이 같으면 supports 를 주지 않는다", () => {
    expect(topLabel({ supports: 0.5, contradicts: 0, unsupported: 0.5 })).toBe("unsupported");
  });

  it("기본 임계값은 교정 전 v0 이다", () => {
    expect(DEFAULT_THRESHOLDS).toEqual({ accept: 0.8, reject: 0.2 });
  });
});

describe("summarize, agreement", () => {
  const r = (supports: number, human?: ClaimResult["human"]): ClaimResult => ({
    ...judge({ supports, contradicts: supports < 0.1 ? 1 - supports : 0, unsupported: supports < 0.1 ? 0 : 1 - supports }),
    human,
  });

  it("세 구간, 반대, 읽지 못함, 인용 없는 문장을 센다", () => {
    const s = summarize([
      { answered: true, uncited: 2, results: [r(0.9), r(0.5), r(0.05), judge(null)] },
      { answered: false, uncited: 0, results: [] },
    ]);
    expect(s).toMatchObject({
      questions: 2,
      unanswered: 1,
      claims: 4,
      accepted: 1,
      deferred: 2,
      rejected: 1,
      contradicts: 1,
      unreadable: 1,
      uncitedSentences: 2,
      acceptRate: 0.25,
      deferRate: 0.5,
    });
  });

  it("쌍이 없으면 비율은 null 이다", () => {
    expect(summarize([]).acceptRate).toBeNull();
  });

  it("거짓 수락과 거짓 기각을 자동 판정분에서만 센다", () => {
    const a = agreement([
      r(0.9, "supports"),
      r(0.9, "unsupported"), // 거짓 수락
      r(0.05, "supports"), // 거짓 기각
      r(0.5, "supports"), // 보류, 위험에 들지 않는다. 동점이라 최고 판정은 unsupported
      r(0.9, null),
    ]);
    expect(a).toMatchObject({ labeled: 4, automatic: 3, falseAccept: 1, falseReject: 1, sameLabel: 1 });
    expect(a.selectiveRisk).toBeCloseTo(2 / 3);
    expect(a.labelAgreement).toBeCloseTo(0.25);
  });
});
