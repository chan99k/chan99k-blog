import { describe, it, expect } from "vitest";
import {
  INTERVIEW_QUESTIONS,
  findQuestion,
  pickQuestion,
  resolveSeedQuestion,
  type InterviewQuestion,
} from "../src/domain/interview/Question";

const q = (id: string): InterviewQuestion => ({ id, category: "spring", text: id });

describe("pickQuestion", () => {
  it("빈 풀이면 null을 반환한다", () => {
    expect(pickQuestion([])).toBeNull();
  });

  it("주입한 난수에 해당하는 질문을 고른다", () => {
    const pool = [q("a"), q("b"), q("c")];
    expect(pickQuestion(pool, undefined, () => 0)?.id).toBe("a");
    expect(pickQuestion(pool, undefined, () => 0.5)?.id).toBe("b");
    expect(pickQuestion(pool, undefined, () => 0.99)?.id).toBe("c");
  });

  it("random이 1.0을 반환해도 범위를 벗어나지 않는다", () => {
    expect(pickQuestion([q("a"), q("b")], undefined, () => 1)?.id).toBe("b");
  });

  it("현재 질문은 후보에서 제외한다 — 새로고침이 항상 눈에 보이게", () => {
    const pool = [q("a"), q("b"), q("c")];
    expect(pickQuestion(pool, "a", () => 0)?.id).toBe("b");
  });

  it("어떤 난수를 넣어도 제외된 질문은 나오지 않는다", () => {
    const pool = [q("a"), q("b"), q("c")];
    for (const r of [0, 0.2, 0.4, 0.6, 0.8, 0.99, 1]) {
      expect(pickQuestion(pool, "b", () => r)?.id).not.toBe("b");
    }
  });

  it("풀 크기가 1이면 제외를 무시하고 그 질문을 돌려준다", () => {
    expect(pickQuestion([q("only")], "only", () => 0)?.id).toBe("only");
  });
});

describe("findQuestion", () => {
  it("id로 질문을 찾는다", () => {
    expect(findQuestion("tx-requires-new")?.category).toBe("spring");
  });

  it("모르는 id와 undefined는 null", () => {
    expect(findQuestion("nope")).toBeNull();
    expect(findQuestion(undefined)).toBeNull();
  });
});

describe("resolveSeedQuestion", () => {
  it("아는 id면 그 질문을 그대로 확정한다", () => {
    expect(resolveSeedQuestion("java-gc-pause")?.id).toBe("java-gc-pause");
  });

  it("모르는 id면 거부하지 않고 서버가 하나 고른다 — 낡은 클라이언트 사본 대비", () => {
    const resolved = resolveSeedQuestion("client-sent-garbage", () => 0);
    expect(resolved?.id).toBe(INTERVIEW_QUESTIONS[0].id);
  });

  it("id가 없어도 질문을 돌려준다", () => {
    expect(resolveSeedQuestion(undefined, () => 0)).not.toBeNull();
  });

  it("어떤 입력을 줘도 결과는 항상 서버 풀 안의 질문이다", () => {
    const ids = new Set(INTERVIEW_QUESTIONS.map((item) => item.id));
    for (const input of ["nope", "", "tx-requires-new", undefined]) {
      const resolved = resolveSeedQuestion(input, () => 0.3);
      expect(ids.has(resolved!.id)).toBe(true);
    }
  });
});

describe("INTERVIEW_QUESTIONS", () => {
  it("id가 중복되지 않는다 — 제외 로직이 두 질문을 동시에 지우지 않도록", () => {
    const ids = INTERVIEW_QUESTIONS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("제외가 성립하려면 2개 이상이어야 한다", () => {
    expect(INTERVIEW_QUESTIONS.length).toBeGreaterThan(1);
  });
});
