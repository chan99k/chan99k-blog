import { describe, it, expect } from "vitest";
import type { KeyRecord } from "../src/domain/access/KeyRecord";
import { decideUsage } from "../src/domain/access/UsagePolicy";

// KV도 시각도 없이 도는 순수 판정 — 경계값을 여기서 값싸게 고정한다.
const record: KeyRecord = { key: "k", tier: "sonnet", dailyLimit: 2, monthlyLimit: 5 };

describe("decideUsage", () => {
  it("두 한도 모두 여유가 있으면 허용하고 양쪽 윈도우를 소비한다", () => {
    expect(decideUsage(record, { day: 1, month: 4 })).toEqual({
      allowed: true,
      consume: ["day", "month"],
    });
  });

  it("일 소비량이 한도와 같아지는 순간 차단한다 (경계값)", () => {
    expect(decideUsage(record, { day: 2, month: 0 })).toEqual({ allowed: false, window: "day" });
  });

  it("일 한도에 여유가 있어도 월 한도에 도달하면 차단한다", () => {
    expect(decideUsage(record, { day: 0, month: 5 })).toEqual({ allowed: false, window: "month" });
  });

  it("둘 다 초과면 일 한도를 사유로 보고한다 (판정 순서)", () => {
    expect(decideUsage(record, { day: 9, month: 9 })).toEqual({ allowed: false, window: "day" });
  });
});
