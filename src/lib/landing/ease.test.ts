import { describe, expect, it } from "vitest";
import { easeInOutCubic, easeOutBack, easeOutCubic } from "./ease";

const EASES = { easeOutCubic, easeInOutCubic, easeOutBack: (t: number) => easeOutBack(t) };

describe("장면 이징", () => {
  it.each(Object.entries(EASES))("%s 는 0 에서 0, 1 에서 1 이다. 펼친 모습(진행도 1)이 정확히 끝 상태여야 해서다", (_, ease) => {
    expect(ease(0)).toBeCloseTo(0, 10);
    expect(ease(1)).toBeCloseTo(1, 10);
  });

  it.each(Object.entries(EASES))("%s 는 범위 밖 입력을 끝값으로 묶는다", (_, ease) => {
    expect(ease(-3)).toBeCloseTo(0, 10);
    expect(ease(5)).toBeCloseTo(1, 10);
    expect(ease(Number.NaN)).toBeCloseTo(0, 10);
  });

  it("easeOutBack 은 끝 가까이에서 1 을 살짝 넘는다", () => {
    expect(easeOutBack(0.8)).toBeGreaterThan(1);
    expect(easeOutBack(0.8, 0)).toBeLessThanOrEqual(1);
  });

  it("easeOutCubic 은 가운데에서 이미 절반을 넘는다", () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 10);
  });
});
