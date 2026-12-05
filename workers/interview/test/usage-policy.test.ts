import { describe, it, expect } from "vitest";
import { inviteLinkOf } from "../src/domain/access/InviteLink";
import { accessLevelOf } from "../src/domain/access/AccessLevel";
import type { OwnerKeyRecord, ReviewerKeyRecord } from "../src/domain/access/KeyRecord";
import { decideUsage, denialOf, remainingTurns } from "../src/domain/access/UsagePolicy";

// KV도 네트워크도 없이 도는 순수 판정. 경계값을 여기서 값싸게 고정한다.
const NOW = new Date("2026-08-15T00:00:00Z");

const owner: OwnerKeyRecord = { role: "owner", key: "owner:me" };

const reviewer = (over: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key: "invite:abc",
  company: "테스트회사",
  totalLimit: 15,
  expiresAt: "2026-09-05T00:00:00Z",
  issuedAt: "2026-08-15T00:00:00Z",
  ...over,
});

/** 레코드와 상태(쓴 턴 수, 회수)로 초대 링크를 만든다 */
const link = (used: number, over: Partial<ReviewerKeyRecord> = {}, revokedAt?: string) =>
  inviteLinkOf(reviewer(over), { used, ...(revokedAt ? { revokedAt } : {}) });

describe("decideUsage: owner", () => {
  it("무제한이고 계량하지 않는다 (metered=false, 쓴 턴 수를 건드리면 안 된다는 신호)", () => {
    expect(decideUsage(owner, NOW)).toEqual({ allowed: true, metered: false });
  });
});

describe("decideUsage: 초대 링크", () => {
  it("총량·만료 모두 여유가 있으면 허용하고 계량한다", () => {
    expect(decideUsage(link(14), NOW)).toEqual({ allowed: true, metered: true });
  });

  it("쓴 턴 수가 총량과 같아지는 순간 차단한다 (경계값)", () => {
    expect(decideUsage(link(15), NOW)).toEqual({ allowed: false, reason: "exhausted" });
  });

  it("만료 시각에 도달하는 순간 만료다 (경계값)", () => {
    expect(decideUsage(link(0), new Date("2026-09-05T00:00:00Z"))).toEqual({ allowed: false, reason: "expired" });
    expect(decideUsage(link(0), new Date("2026-09-04T23:59:59Z"))).toEqual({ allowed: true, metered: true });
  });

  it("총량이 남아 있어도 만료가 이긴다 (먼저 걸리는 쪽)", () => {
    expect(decideUsage(link(0), new Date("2026-10-01T00:00:00Z"))).toEqual({ allowed: false, reason: "expired" });
  });

  it("회수는 만료와 총량보다 먼저 이긴다 (유출 대응 우선순위). 상태의 회수와 레코드의 손 회수 둘 다 회수다", () => {
    for (const revoked of [link(0, {}, "2026-08-14T00:00:00Z"), link(0, { revoked: true })]) {
      expect(decideUsage(revoked, NOW)).toEqual({ allowed: false, reason: "revoked" });
    }
    // 만료·소진 조건까지 겹쳐도 사유는 revoked 로 보고된다
    expect(denialOf(link(99, { revoked: true }), new Date("2026-10-01T00:00:00Z"))).toBe("revoked");
  });

  it("만료 시각이 파싱 불가하면 막는 쪽으로 넘어진다", () => {
    expect(denialOf(link(0, { expiresAt: "쓰레기값" }), NOW)).toBe("expired");
  });

  it("남은 턴은 0 아래로 내려가지 않는다", () => {
    expect(remainingTurns(link(6))).toBe(9);
    expect(remainingTurns(link(20))).toBe(0);
  });
});

describe("inviteLinkOf: 레코드와 초대 링크 상태를 합친다 (ADR-049 결정 4, 6)", () => {
  const legacy = reviewer({
    firstSeenAt: "2026-08-16T00:00:00Z",
    lastSeenAt: "2026-08-17T00:00:00Z",
    consent: { transferAt: "2026-08-16T00:00:00Z" },
  });

  it("상태에 값이 없으면 C9K-501 이전 레코드의 방문 시각과 동의를 대신 읽는다", () => {
    expect(inviteLinkOf(legacy, { used: 2 })).toMatchObject({
      used: 2,
      revoked: false,
      firstSeenAt: "2026-08-16T00:00:00Z",
      lastSeenAt: "2026-08-17T00:00:00Z",
      consent: { transferAt: "2026-08-16T00:00:00Z" },
    });
  });

  it("상태에 값이 있으면 상태가 이긴다", () => {
    const state = {
      used: 3,
      firstSeenAt: "2026-08-20T00:00:00Z",
      lastSeenAt: "2026-08-21T00:00:00Z",
      consent: { transferAt: "2026-08-20T00:00:00Z", recordsAt: "2026-08-20T00:00:00Z" },
    };
    expect(inviteLinkOf(legacy, state)).toMatchObject(state);
  });

  it("상태를 읽지 못하면(null) 레코드만으로 합치고 쓴 턴 수는 0 이다", () => {
    expect(inviteLinkOf(reviewer({ revoked: true }), null)).toMatchObject({ used: 0, revoked: true });
  });
});

describe("열람 등급 (ADR-049 결정 8, C9K-503)", () => {
  it("레코드의 등급을 그대로 싣는다", () => {
    expect(inviteLinkOf(reviewer({ accessLevel: "sensitive" }), { used: 0 }).accessLevel).toBe("sensitive");
    expect(inviteLinkOf(reviewer({ accessLevel: "portfolio" }), null).accessLevel).toBe("portfolio");
  });

  it("등급이 없는 기존 레코드는 포트폴리오다", () => {
    expect(inviteLinkOf(reviewer(), { used: 0 }).accessLevel).toBe("portfolio");
  });

  it("모르는 값(손으로 고친 오타 등)은 민감 자료로 올리지 않고 포트폴리오다", () => {
    const typo = { ...reviewer(), accessLevel: "Sensitive" } as unknown as ReviewerKeyRecord;
    expect(inviteLinkOf(typo, null).accessLevel).toBe("portfolio");
    expect(accessLevelOf(undefined)).toBe("portfolio");
    expect(accessLevelOf(1)).toBe("portfolio");
    expect(accessLevelOf("sensitive")).toBe("sensitive");
  });

  it("기존 레코드에 남은 tier 는 읽지 않고 판정에도 끼어들지 않는다", () => {
    const legacy = { ...reviewer(), tier: "sonnet" } as unknown as ReviewerKeyRecord;
    const link = inviteLinkOf(legacy, { used: 3 });
    expect(link.accessLevel).toBe("portfolio");
    expect(remainingTurns(link)).toBe(12);
    expect(denialOf(link, NOW)).toBeNull();
  });
});
