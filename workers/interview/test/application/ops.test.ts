import { describe, expect, it } from "vitest";
import type { BudgetLedger, ChatRecordAdmin, ChatSpendReader } from "../../src/application/ports";
import { inviteLinks } from "../../src/application/usecases/InviteLinks";
import { readOpsSummary } from "../../src/application/usecases/ReadOpsSummary";
import type { KeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import type { ChatTurnRecord } from "../../src/domain/chat/ChatRecord";
import type { UnansweredQuestion } from "../../src/domain/chat/Unanswered";
import { inviteWorld } from "../fixtures/invite";

/**
 * 운영 화면 유스케이스(C9K-434, C9K-501). 저장소는 메모리 가짜다(ADR-035).
 * 초대 링크마다의 회수와 지우기 규칙은 invite-links.test.ts 가 본다. 여기는 요약의 숫자와, 지우기가 채팅 기록 저장소와
 * 맞물리는 부분(다른 링크를 건드리지 않음, 지우는 도중에 쓰인 기록)을 본다.
 */
const NOW = new Date("2026-12-04T03:00:00.000Z");
const A = "invite:a";
const B = "invite:b";

const invite = (key: string, extra: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key,
  company: `회사 ${key}`,
  totalLimit: 15,
  expiresAt: "2026-12-20T00:00:00.000Z",
  issuedAt: "2026-11-30T00:00:00.000Z",
  ...extra,
});

const turn = (keyId: string, slugs: string[]): ChatTurnRecord => ({
  v: 1,
  keyId,
  date: "2026-12-03",
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  costKrw: 3,
  answered: true,
  cites: slugs.map((slug, i) => ({ kind: "post" as const, slug, pid: `p-x-${i}` })),
});

function world(records: KeyRecord[]) {
  const w = inviteWorld(records);
  const turns: ChatTurnRecord[] = [turn(A, ["retry", "retry", "giftify"]), turn(A, ["retry"]), turn(B, ["giftify"])];
  const unanswered: UnansweredQuestion[] = [
    { week: "2026-W48", text: "지난주 질문" },
    { week: "2026-W49", text: "나".repeat(700) },
  ];
  const chatRecords: ChatRecordAdmin = {
    listTurns: async () => [...turns],
    listUnanswered: async () => [...unanswered],
    removeTurns: async (keyId) => {
      const before = turns.length;
      for (let i = turns.length - 1; i >= 0; i--) if (turns[i].keyId === keyId) turns.splice(i, 1);
      return before - turns.length;
    },
  };
  const links = inviteLinks({ keys: w.keys, directory: w.directory, state: w.state, chatRecords });
  const budget: BudgetLedger = { spent: async () => 125, accrue: async () => undefined };
  const chatSpend: ChatSpendReader = { spent: async () => 812.5 };
  return { w, turns, links, chatRecords, deps: { budget, inviteLinks: links, chatRecords, chatSpend } };
}

describe("readOpsSummary", () => {
  it("이번 달은 한국 시간 달이다. 말일 15:00 UTC 부터 다음 달로 보인다 (C9K-471, 경계값)", async () => {
    const t = world([invite(A)]);
    expect((await readOpsSummary(t.deps, new Date("2026-11-30T14:59:59.000Z"))).month).toBe("2026-11");
    expect((await readOpsSummary(t.deps, new Date("2026-11-30T15:00:00.000Z"))).month).toBe("2026-12");
  });

  it("두 몫의 지출과 상한, 링크별 남은 질문 수(초대 링크 상태의 카운트), 방문 시각, 인용된 글을 센다", async () => {
    const t = world([
      invite(A, { firstSeenAt: "2026-12-01T00:00:00.000Z" }),
      invite(B, { issuedAt: "2026-12-01T00:00:00.000Z", accessLevel: "sensitive" }),
      { role: "owner", key: "owner:me" },
    ]);
    t.w.setUsed(A, 4);
    t.w.setUsed(B, 5);
    await t.links.visit(B, NOW);
    const summary = await readOpsSummary(t.deps, NOW);

    expect(summary.month).toBe("2026-12");
    expect(summary.spend).toEqual({
      chat: { spentKrw: 812.5, budgetKrw: 10000 },
      interview: { spentKrw: 125, budgetKrw: 5000 },
      totalBudgetKrw: 15000,
    });
    // 최근 발급이 먼저다. owner 레코드는 목록에 없다
    expect(summary.invites.map((i) => i.keyId)).toEqual([B, A]);
    // 열람 등급은 레코드의 값이고, 등급이 없는 기존 레코드(A)는 포트폴리오다 (C9K-503)
    expect(summary.invites.map((i) => i.accessLevel)).toEqual(["sensitive", "portfolio"]);
    expect(summary.invites[0]).toMatchObject({ keyId: B, used: 5, remaining: 10, chatTurns: 1, firstSeenAt: NOW.toISOString() });
    // 상태에 방문이 없으면 예전 레코드의 방문 시각을 대신 읽는다
    expect(summary.invites[1]).toMatchObject({
      keyId: A,
      used: 4,
      remaining: 11,
      chatTurns: 2,
      chatCostKrw: 6,
      firstSeenAt: "2026-12-01T00:00:00.000Z",
    });
    // 한 턴이 같은 글을 여러 번 인용해도 하나로 센다
    expect(summary.invites[1].topCited).toEqual([
      { kind: "post", slug: "retry", turns: 2 },
      { kind: "post", slug: "giftify", turns: 1 },
    ]);
    expect(summary.topCited).toEqual([
      { kind: "post", slug: "giftify", turns: 2 },
      { kind: "post", slug: "retry", turns: 2 },
    ]);
  });

  it("상태는 회수, 만료, 소진 순으로 판정한다. 회수는 상태의 회수와 손 회수 둘 다다", async () => {
    const t = world([
      invite(A, { revoked: true, expiresAt: "2026-01-01T00:00:00.000Z" }),
      invite(B, { expiresAt: "2026-12-01T00:00:00.000Z" }),
      invite("invite:c", { totalLimit: 3 }),
      invite("invite:d"),
      invite("invite:e"),
    ]);
    t.w.setUsed("invite:c", 3);
    await t.links.revoke("invite:e", NOW);
    const byKey = Object.fromEntries((await readOpsSummary(t.deps, NOW)).invites.map((i) => [i.keyId, i]));
    expect(byKey[A].status).toBe("revoked");
    expect(byKey[B].status).toBe("expired");
    expect(byKey["invite:c"]).toMatchObject({ status: "exhausted", remaining: 0 });
    expect(byKey["invite:d"].status).toBe("active");
    expect(byKey["invite:e"].status).toBe("revoked");
  });

  it("답하지 못한 질문은 최근 주가 먼저이고 500자까지만 나간다", async () => {
    const { unanswered } = await readOpsSummary(world([]).deps, NOW);
    expect(unanswered.map((q) => q.week)).toEqual(["2026-W49", "2026-W48"]);
    expect([...unanswered[0].text]).toHaveLength(500);
  });

  it("장부 바인딩이 없으면 채팅 몫은 null 이다", async () => {
    const t = world([invite(B)]);
    const summary = await readOpsSummary({ ...t.deps, chatSpend: undefined }, NOW);
    expect(summary.spend.chat.spentKrw).toBeNull();
  });

  it("초대 링크 상태를 읽지 못하면 503 이다", async () => {
    const t = world([invite(A)]);
    t.w.control.down = true;
    await expect(readOpsSummary(t.deps, NOW)).rejects.toMatchObject({ code: "INVITE_STATE_UNAVAILABLE", status: 503 });
  });
});

describe("기록 지우기와 초대 레코드까지 지우기", () => {
  it("이 링크의 턴 기록과 쓴 턴 수만 지우고 다른 링크와 KV 레코드는 남긴다", async () => {
    const t = world([invite(A), invite(B)]);
    t.w.setUsed(A, 4);
    t.w.setUsed(B, 5);
    expect(await t.links.erase(A, NOW)).toEqual({ chatTurns: 2 });
    expect(t.turns.map((x) => x.keyId)).toEqual([B]);
    expect(t.w.records.get(A)).toEqual(invite(A));
    expect((await t.links.find(A))?.used).toBe(0);
    expect((await t.links.find(B))?.used).toBe(5);
  });

  it("지우는 도중에 쓰인 턴 기록(줄을 비우기 직전에 끝난 턴)은 두 번째 지우기가 지운다 (C9K-471)", async () => {
    const t = world([invite(A), invite(B)]);
    let first = true;
    const links = inviteLinks({
      keys: t.w.keys,
      directory: t.w.directory,
      state: t.w.state,
      chatRecords: {
        removeTurns: async (k: string) => {
          const n = await t.chatRecords.removeTurns(k);
          if (first) {
            first = false;
            // 줄을 비우기 직전에 잠금을 푼 턴이 이제야 기록을 쓴다
            t.turns.push({ ...t.turns.find((x) => x.keyId === B)!, keyId: A });
          }
          return n;
        },
      },
    });
    expect(await links.erase(A, NOW)).toEqual({ chatTurns: 3 });
    expect(t.turns.map((x) => x.keyId)).toEqual([B]);
  });

  it("없는 초대와 owner 레코드의 기록 지우기는 INVITE_NOT_FOUND 이고 아무것도 지우지 않는다", async () => {
    const t = world([{ role: "owner", key: A }]);
    await expect(t.links.erase(A, NOW)).rejects.toMatchObject({ code: "INVITE_NOT_FOUND", status: 404 });
    await expect(t.links.erase("invite:none", NOW)).rejects.toMatchObject({ code: "INVITE_NOT_FOUND" });
    expect(t.turns).toHaveLength(3);
  });

  it("초대 레코드까지 지우기는 KV 레코드와 상태를 지우고 다른 링크는 남긴다", async () => {
    const t = world([invite(A), invite(B)]);
    await t.links.visit(A, NOW);
    expect(await t.links.remove(A, NOW)).toEqual({ chatTurns: 2, recordRemoved: true });
    expect(t.w.records.has(A)).toBe(false);
    // 회수만 남았다가 알람(5분 뒤)이 모두 지운다
    expect(t.w.states.get(A)).toEqual({ revokedAt: NOW.toISOString(), erasing: true });
    t.w.finishErase(A);
    expect(t.w.states.has(A)).toBe(false);
    expect(t.w.records.get(B)).toEqual(invite(B));
  });
});
