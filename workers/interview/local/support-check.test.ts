import { describe, expect, it } from "vitest";
import type { ChatModel, ChatModelEvent } from "../src/application/ports";
import { BUNDLE_KEY, docKey } from "../src/domain/chat/PublicCorpus";
import { BUNDLE, RETRY_DOC } from "../test/fixtures/chat";
import { askOnce, memoryCorpus, parseQuestions, parseRows, parseThresholds, reband, runSupportCheck } from "./support-check";

const CORPUS_FILE = {
  entries: [
    { key: BUNDLE_KEY, value: BUNDLE },
    { key: docKey({ kind: "post", slug: "retry" }), value: RETRY_DOC },
  ],
};

/** 정해 둔 라운드를 차례로 내는 가짜 모델. 실제 Claude 는 부르지 않는다(외부 경계) */
function scriptedModel(rounds: ChatModelEvent[][]): ChatModel {
  const queue = [...rounds];
  return {
    call: async () => {
      const round = queue.shift() ?? [];
      return (async function* () {
        for (const e of round) yield e;
      })();
    },
  };
}

const usage: ChatModelEvent = { type: "usage", usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0 } };

describe("parseQuestions", () => {
  it("빈 줄과 주석을 건너뛴다", () => {
    expect(parseQuestions("# 세트 v1\n결제 재시도는?\n\n  역할은?  \n")).toEqual(["결제 재시도는?", "역할은?"]);
  });
});

describe("askOnce", () => {
  it("owner 로 실제 채팅 유스케이스를 돌려 도구로 읽은 문단의 인용을 답에 싣는다", async () => {
    const model = scriptedModel([
      [{ type: "tool_use", id: "t1", name: "read_section", input: { doc: "post:retry", section: "why" } }, usage],
      [{ type: "text", text: "멱등 키로 막았습니다 [[s2]]." }, usage],
    ]);
    const answer = await askOnce(memoryCorpus(CORPUS_FILE), model, "결제 재시도는 어떻게 했나요?");
    expect(answer?.answered).toBe(true);
    const sources = answer!.parts.flatMap((p) => (p.kind === "sources" ? p.sources : []));
    expect(sources.map((s) => s.pid)).toEqual(["p-why-2"]);
  });

  it("공개 자료 파일 모양이 틀리면 던진다", () => {
    expect(() => memoryCorpus({})).toThrow(/npm run build/);
  });
});

describe("runSupportCheck", () => {
  it("쌍마다 판정하고, 질문 실패와 판정 실패를 따로 센다", async () => {
    const corpus = memoryCorpus(CORPUS_FILE);
    const errors: string[] = [];
    const run = await runSupportCheck({
      questions: ["q1", "q2"],
      ask: async (q) => {
        if (q === "q2") throw new Error("Claude API 오류 (529)");
        return askOnce(
          corpus,
          scriptedModel([[{ type: "text", text: "백엔드를 맡았습니다 [[b1]]. 멱등 키도 썼습니다 [[b2]]." }, usage]]),
          q,
        );
      },
      judgeCall: async (claim) => {
        if (claim.pid === "faq-hidden") throw new Error("판정 호출 실패 (500)");
        return '{"supports":0.9,"contradicts":0.05,"unsupported":0.05}';
      },
      onError: (what, message) => errors.push(`${what}:${message}`),
    });
    expect(run.failed).toEqual([2]);
    expect(run.rows.map((r) => [r.pid, r.band, r.human])).toEqual([
      ["faq-role", "accept", null],
      ["faq-hidden", "defer", null],
    ]);
    expect(errors).toEqual(["judge:판정 호출 실패 (500)", "ask:Claude API 오류 (529)"]);
  });
});

describe("parseRows", () => {
  it("human 칸이 판정 이름이 아니면 라벨 없음으로 읽는다", () => {
    const rows = parseRows(
      [
        JSON.stringify({ probs: null, label: null, band: "defer", human: "supports" }),
        JSON.stringify({ probs: null, label: null, band: "defer", human: "맞음" }),
        "",
      ].join("\n"),
    );
    expect(rows.map((r) => r.human)).toEqual(["supports", null]);
  });
});

describe("parseThresholds", () => {
  it("값이 없으면 기본값", () => {
    expect(parseThresholds()).toEqual({ accept: 0.8, reject: 0.2 });
  });

  it("숫자가 아니거나 순서가 뒤집히면 null", () => {
    expect(parseThresholds("0,8")).toBeNull();
    expect(parseThresholds("0.2", "0.8")).toBeNull();
    expect(parseThresholds("0.5", "0.5")).toBeNull();
    expect(parseThresholds("1.2")).toBeNull();
    expect(parseThresholds(undefined, "-0.1")).toBeNull();
  });

  it("바른 값은 그대로", () => {
    expect(parseThresholds("0.6", "0.3")).toEqual({ accept: 0.6, reject: 0.3 });
  });
});

describe("reband", () => {
  it("저장된 확률로 새 임계값의 band 를 다시 매기고 사람 라벨은 둔다", () => {
    const rows = parseRows(
      [
        JSON.stringify({ probs: { supports: 0.7, contradicts: 0.1, unsupported: 0.2 }, label: "supports", band: "defer", human: "supports" }),
        JSON.stringify({ probs: null, label: null, band: "defer", human: "unsupported" }),
      ].join("\n"),
    );
    const out = reband(rows, { accept: 0.6, reject: 0.2 });
    expect(out.map((r) => r.band)).toEqual(["accept", "defer"]);
    expect(out.map((r) => r.human)).toEqual(["supports", "unsupported"]);
  });
});
