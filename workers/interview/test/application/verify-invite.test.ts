import { describe, expect, it } from "vitest";
import { verifyInvite } from "../../src/application/usecases/VerifyInvite";
import type { InviteTokenReader } from "../../src/application/ports";
import type { ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import { inviteWorld } from "../fixtures/invite";

const TOKEN = "invite-token-1";
const NOW = new Date("2026-12-05T00:00:00Z");

function fixedRecord(totalLimit: number): ReviewerKeyRecord {
  return {
    role: "reviewer",
    key: "invite:key-1",
    tier: "sonnet",
    company: "acme",
    totalLimit,
    expiresAt: "2999-01-01T00:00:00.000Z",
    issuedAt: "2020-01-01T00:00:00.000Z",
  };
}

const invites: InviteTokenReader = { read: async (token) => (token === TOKEN ? "invite:key-1" : null) };

describe("verifyInvite turnsRemaining", () => {
  it.each([
    [0, 15],
    [6, 9],
    [20, 0],
  ])("쓴 턴 %i -> turnsRemaining %i (초대 링크 상태의 카운트, 0 아래로 내려가지 않는다)", async (used, expected) => {
    const w = inviteWorld([fixedRecord(15)]);
    w.setUsed("invite:key-1", used);
    const result = await verifyInvite({ invites, inviteLinks: w.links }, TOKEN, NOW);
    expect(result.turnsRemaining).toBe(expected);
  });

  it("서명이 틀린 토큰은 401 이고 상태를 건드리지 않는다", async () => {
    const w = inviteWorld([fixedRecord(15)]);
    await expect(verifyInvite({ invites, inviteLinks: w.links }, "forged", NOW)).rejects.toMatchObject({
      code: "INVALID_INVITE",
      status: 401,
    });
    expect(w.calls).toEqual([]);
  });
});
