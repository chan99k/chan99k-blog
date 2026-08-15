import { describe, it, expect } from "vitest";
import { pickQuestion } from "./questions";
import type { InterviewQuestion } from "@/data/interview-questions";
import { INTERVIEW_QUESTIONS } from "@/data/interview-questions";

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
    const pool = [q("a"), q("b")];
    expect(pickQuestion(pool, undefined, () => 1)?.id).toBe("b");
  });

  it("현재 질문은 후보에서 제외한다 — 새로고침이 항상 눈에 보이게", () => {
    const pool = [q("a"), q("b"), q("c")];
    // 제외가 없으면 0은 "a"를 고른다. "a"를 빼면 같은 난수가 "b"가 되어야 한다.
    expect(pickQuestion(pool, "a", () => 0)?.id).toBe("b");
  });

  it("어떤 난수를 넣어도 제외된 질문은 나오지 않는다", () => {
    const pool = [q("a"), q("b"), q("c")];
    for (const r of [0, 0.2, 0.4, 0.6, 0.8, 0.99, 1]) {
      expect(pickQuestion(pool, "b", () => r)?.id).not.toBe("b");
    }
  });

  it("풀 크기가 1이면 제외를 무시하고 그 질문을 돌려준다", () => {
    const pool = [q("only")];
    expect(pickQuestion(pool, "only", () => 0)?.id).toBe("only");
  });

  it("실제 질문 풀의 id가 중복되지 않는다 — 제외 로직이 두 질문을 동시에 지우지 않도록", () => {
    const ids = INTERVIEW_QUESTIONS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("실제 질문 풀은 제외가 성립하려면 2개 이상이어야 한다", () => {
    expect(INTERVIEW_QUESTIONS.length).toBeGreaterThan(1);
  });
});
