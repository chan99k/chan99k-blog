import { describe, it, expect } from "vitest";
import type { OwnerKeyRecord, ReviewerKeyRecord } from "../src/domain/access/KeyRecord";
import { TALLY_RETAIN_AFTER_EXPIRY_MS, decideUsage, tallyMayRemain } from "../src/domain/access/UsagePolicy";

// KV도 네트워크도 없이 도는 순수 판정 — 경계값을 여기서 값싸게 고정한다.
const NOW = new Date("2026-08-15T00:00:00Z");

const owner: OwnerKeyRecord = { role: "owner", key: "owner:me", tier: "sonnet" };

const reviewer = (over: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key: "invite:abc",
  tier: "sonnet",
  company: "테스트회사",
  totalLimit: 15,
  expiresAt: "2026-09-05T00:00:00Z",
  issuedAt: "2026-08-15T00:00:00Z",
  ...over,
});

describe("decideUsage — owner", () => {
  it("무제한이다: 소비량이 아무리 커도 허용한다", () => {
    expect(decideUsage(owner, { total: 999_999 }, NOW)).toEqual({ allowed: true, metered: false });
  });

  it("계량하지 않는다 (metered=false — 카운터를 건드리면 안 된다는 신호)", () => {
    const decision = decideUsage(owner, { total: 0 }, NOW);
    expect(decision).toMatchObject({ allowed: true, metered: false });
  });
});

describe("decideUsage — reviewer", () => {
  it("총량·만료 모두 여유가 있으면 허용하고 계량한다", () => {
    expect(decideUsage(reviewer(), { total: 14 }, NOW)).toEqual({ allowed: true, metered: true });
  });

  it("소비량이 총량과 같아지는 순간 차단한다 (경계값)", () => {
    expect(decideUsage(reviewer(), { total: 15 }, NOW)).toEqual({
      allowed: false,
      reason: "exhausted",
    });
  });

  it("만료 시각에 도달하는 순간 만료다 (경계값)", () => {
    const at = new Date("2026-09-05T00:00:00Z");
    expect(decideUsage(reviewer(), { total: 0 }, at)).toEqual({
      allowed: false,
      reason: "expired",
    });
    const justBefore = new Date("2026-09-04T23:59:59Z");
    expect(decideUsage(reviewer(), { total: 0 }, justBefore)).toEqual({
      allowed: true,
      metered: true,
    });
  });

  it("총량이 남아 있어도 만료가 이긴다 (먼저 걸리는 쪽)", () => {
    const at = new Date("2026-10-01T00:00:00Z");
    expect(decideUsage(reviewer(), { total: 0 }, at)).toEqual({
      allowed: false,
      reason: "expired",
    });
  });

  it("회수는 만료·총량보다 먼저 이긴다 (유출 대응 우선순위)", () => {
    const revoked = reviewer({ revoked: true });
    expect(decideUsage(revoked, { total: 0 }, NOW)).toEqual({ allowed: false, reason: "revoked" });
    // 만료·소진 조건까지 겹쳐도 사유는 revoked 로 보고된다
    const at = new Date("2026-10-01T00:00:00Z");
    expect(decideUsage(revoked, { total: 99 }, at)).toEqual({ allowed: false, reason: "revoked" });
  });

  it("만료 시각이 파싱 불가하면 막는 쪽으로 넘어진다", () => {
    expect(decideUsage(reviewer({ expiresAt: "쓰레기값" }), { total: 0 }, NOW)).toEqual({
      allowed: false,
      reason: "expired",
    });
  });
});

describe("tallyMayRemain: KV 집계가 남아 있을 수 있는가 (C9K-471)", () => {
  it("만료 + 하루 + 한 시간 전까지는 남아 있을 수 있고, 그 뒤로는 없다 (경계값)", () => {
    const r = reviewer({ expiresAt: "2026-12-01T00:00:00.000Z" });
    const edge = Date.parse("2026-12-01T00:00:00.000Z") + TALLY_RETAIN_AFTER_EXPIRY_MS + 3_600_000;
    expect(tallyMayRemain(r, new Date(edge - 1))).toBe(true);
    expect(tallyMayRemain(r, new Date(edge))).toBe(false);
  });

  it("만료 시각을 읽을 수 없으면 남아 있다고 본다(세는 쪽)", () => {
    expect(tallyMayRemain(reviewer({ expiresAt: "언젠가" }), new Date())).toBe(true);
  });
});
