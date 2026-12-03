import { describe, expect, it } from "vitest";
import { STAGE_PHASES, stagePhases } from "./phases";

describe("stagePhases", () => {
  it("처음에는 모두 0 이고 끝에는 모두 1 이다", () => {
    expect(stagePhases(0)).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(stagePhases(1)).toEqual({ a: 1, b: 1, c: 1, d: 1 });
  });

  it("a, b, c 는 앞 단계가 끝난 뒤에 다음이 시작한다", () => {
    const keys = ["a", "b", "c"] as const;
    for (let i = 1; i < keys.length; i++) {
      const prev = STAGE_PHASES[keys[i - 1]];
      expect(STAGE_PHASES[keys[i]].start).toBeGreaterThanOrEqual(prev.start + prev.length - 1e-9);
    }
  });

  it("편지지(d)는 선물이 다 튀어나오기 조금 앞서 나오기 시작한다. 선물 사이에서 나오는 모습이다", () => {
    const c = STAGE_PHASES.c;
    expect(STAGE_PHASES.d.start).toBeGreaterThan(c.start);
    expect(STAGE_PHASES.d.start).toBeLessThan(c.start + c.length);
    expect(c.start + c.length - STAGE_PHASES.d.start).toBeLessThanOrEqual(0.05);
  });

  it("마지막 단계는 진행도 1 이전에 끝난다. 끝까지 내리기 전에 내용이 다 보인다", () => {
    expect(STAGE_PHASES.d.start + STAGE_PHASES.d.length).toBeLessThan(1);
  });

  it("진행도가 늘면 단계 값은 줄지 않는다", () => {
    let prev = stagePhases(0);
    for (let p = 0; p <= 1; p += 0.01) {
      const now = stagePhases(p);
      for (const k of ["a", "b", "c", "d"] as const) expect(now[k]).toBeGreaterThanOrEqual(prev[k]);
      prev = now;
    }
  });
});
