import { describe, expect, it } from "vitest";
import type { ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import { inviteWorld } from "../fixtures/invite";

/**
 * 초대 링크 module(ADR-049, C9K-501)을 인터페이스에서 시험한다. 저장소는 메모리이고 InviteState 와 같은 규칙을 쓴다.
 * 무엇을 보는가: KV 레코드를 다시 쓰지 않는가, 회수와 겹친 쓰기가 회수를 지우지 않는가(C9K-490 을 뒤집은 회귀 시험),
 * 예전 레코드의 값을 대신 읽는가, 상태에 닿지 못할 때 채팅은 막고 초대 확인은 성공하는가, 지우기의 순서와 남기는 것.
 */

const NOW = new Date("2026-12-05T03:00:00Z");
const LATER = new Date("2026-12-05T03:01:00Z");
const KEY = "invite:links";

const reviewer = (over: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key: KEY,
  company: "테스트회사",
  totalLimit: 15,
  expiresAt: "2026-12-24T00:00:00Z",
  issuedAt: "2026-12-01T00:00:00Z",
  ...over,
});

describe("회수와 겹친 쓰기가 회수를 지우지 않는다 (C9K-490 재현을 뒤집은 회귀 시험)", () => {
  it("초대 확인이 회수 전 상태를 읽고, 운영자가 회수한 뒤에 방문을 써도 회수가 남는다", async () => {
    const w = inviteWorld([reviewer()]);
    // C9K-490: 방문 기록이 회수 전 레코드를 읽어 얹어 쓰면서 revoked 를 지웠다. 그 틈(읽기와 쓰기 사이)에 회수를 끼운다
    const recordVisit = w.state.recordVisit;
    w.state.recordVisit = async (...args) => {
      await w.links.revoke(KEY, NOW);
      return recordVisit(...args);
    };
    const visited = await w.links.visit(KEY, NOW);
    // 이 방문은 회수 전에 판정을 마쳤으니 성공한다. 그다음 요청부터 회수가 이긴다
    expect(visited.firstVisit).toBe(true);
    expect((await w.links.find(KEY))?.revoked).toBe(true);
    await expect(w.links.visit(KEY, LATER)).rejects.toMatchObject({ code: "INVITE_REVOKED", status: 403 });
    // 방문 시각도 남는다(서로 다른 필드라 어느 쪽도 덮이지 않는다)
    expect(w.states.get(KEY)?.visit?.firstSeenAt).toBe(NOW.toISOString());
    expect(w.control.kvWrites).toBe(0);
  });

  it("동의 기록이 회수와 겹쳐도 회수가 남고, 다음 동의는 403 이다", async () => {
    const w = inviteWorld([reviewer()]);
    const recordConsent = w.state.recordConsent;
    w.state.recordConsent = async (...args) => {
      await w.links.revoke(KEY, NOW);
      return recordConsent(...args);
    };
    await w.links.consent(KEY, ["transfer"], NOW);
    const link = await w.links.find(KEY);
    expect(link?.revoked).toBe(true);
    expect(link?.consent?.transferAt).toBe(NOW.toISOString());
    await expect(w.links.consent(KEY, ["records"], LATER)).rejects.toMatchObject({ code: "INVITE_REVOKED" });
    expect(w.control.kvWrites).toBe(0);
  });

  it("기록 지우기와 겹친 방문도 회수를 지우지 못한다", async () => {
    const w = inviteWorld([reviewer()]);
    w.setUsed(KEY, 4);
    const recordVisit = w.state.recordVisit;
    w.state.recordVisit = async (...args) => {
      await w.links.erase(KEY, NOW);
      return recordVisit(...args);
    };
    await w.links.visit(KEY, NOW);
    const link = await w.links.find(KEY);
    expect(link).toMatchObject({ revoked: true, used: 0 });
  });
});

describe("visit: 초대 확인", () => {
  it("방문 시각은 상태에 적고 KV 레코드는 다시 쓰지 않는다. 재방문은 처음 시각을 바꾸지 않는다", async () => {
    const w = inviteWorld([reviewer()]);
    expect((await w.links.visit(KEY, NOW)).firstVisit).toBe(true);
    const again = await w.links.visit(KEY, LATER);
    expect(again.firstVisit).toBe(false);
    expect(again.link).toMatchObject({ firstSeenAt: NOW.toISOString(), lastSeenAt: LATER.toISOString() });
    expect(w.control.kvWrites).toBe(0);
  });

  it("C9K-501 이전 레코드의 처음 방문 시각을 대신 읽고 상태로 옮긴다", async () => {
    const w = inviteWorld([reviewer({ firstSeenAt: "2026-12-02T00:00:00.000Z", lastSeenAt: "2026-12-03T00:00:00.000Z" })]);
    expect(await w.links.find(KEY)).toMatchObject({ firstSeenAt: "2026-12-02T00:00:00.000Z" });
    const visited = await w.links.visit(KEY, NOW);
    expect(visited.firstVisit).toBe(false);
    expect(w.states.get(KEY)?.visit).toEqual({ firstSeenAt: "2026-12-02T00:00:00.000Z", lastSeenAt: NOW.toISOString() });
  });

  it("손 회수(레코드의 revoked)와 상태의 회수 모두 403 이다. 만료는 403, 레코드가 없으면 401 이다", async () => {
    const manual = inviteWorld([reviewer({ revoked: true })]);
    await expect(manual.links.visit(KEY, NOW)).rejects.toMatchObject({ code: "INVITE_REVOKED" });
    const expired = inviteWorld([reviewer({ expiresAt: "2026-12-01T00:00:00Z" })]);
    await expect(expired.links.visit(KEY, NOW)).rejects.toMatchObject({ code: "INVITE_EXPIRED" });
    const none = inviteWorld();
    await expect(none.links.visit(KEY, NOW)).rejects.toMatchObject({ code: "INVALID_INVITE", status: 401 });
  });

  it("턴을 다 쓴 초대도 확인은 된다(남은 턴 0)", async () => {
    const w = inviteWorld([reviewer()]);
    w.setUsed(KEY, 15);
    expect((await w.links.visit(KEY, NOW)).link.used).toBe(15);
  });

  it("상태에 닿지 못하면 레코드만으로 판정하고 방문 시각 없이 성공한다 (ADR-049 결정 7)", async () => {
    const w = inviteWorld([reviewer()]);
    w.control.down = true;
    const visited = await w.links.visit(KEY, NOW);
    expect(visited.firstVisit).toBe(false);
    expect(visited.stateKnown).toBe(false);
    expect(visited.link.firstSeenAt).toBeUndefined();
    // 손 회수는 레코드에 있으니 장애 중에도 막는다
    const manual = inviteWorld([reviewer({ revoked: true })]);
    manual.control.down = true;
    await expect(manual.links.visit(KEY, NOW)).rejects.toMatchObject({ code: "INVITE_REVOKED" });
  });

  it("상태가 늦게 답하면 기다리지 않고 방문 시각 없이 성공한다", async () => {
    const w = inviteWorld([reviewer()]);
    w.control.hangVisit = true;
    const visited = await w.links.visit(KEY, NOW);
    expect(visited.firstVisit).toBe(false);
    expect(w.calls).not.toContain("recordVisit");
  });
});

describe("consent: 채팅 동의", () => {
  it("동의는 상태에 적는다. 예전 레코드에 한 항목만 있었으면 그 위에 얹는다", async () => {
    const w = inviteWorld([reviewer({ consent: { transferAt: "2026-12-02T00:00:00.000Z" } })]);
    const link = await w.links.consent(KEY, ["records"], NOW);
    expect(link.consent).toEqual({ transferAt: "2026-12-02T00:00:00.000Z", recordsAt: NOW.toISOString() });
    expect(w.states.get(KEY)?.consent).toEqual(link.consent);
    expect(w.control.kvWrites).toBe(0);
  });

  it("상태에 닿지 못하면 503 이다(채팅은 닫힌 쪽)", async () => {
    const w = inviteWorld([reviewer()]);
    w.control.down = true;
    await expect(w.links.consent(KEY, ["transfer", "records"], NOW)).rejects.toMatchObject({
      code: "INVITE_STATE_UNAVAILABLE",
      status: 503,
    });
    await expect(w.links.find(KEY)).rejects.toMatchObject({ code: "INVITE_STATE_UNAVAILABLE" });
  });
});

describe("revoke, erase, remove: 운영 화면", () => {
  it("회수만 한다. 쓴 턴 수, 방문, 동의, 채팅 기록은 그대로다. 되돌리는 연산은 없다", async () => {
    const w = inviteWorld([reviewer()]);
    w.setUsed(KEY, 3);
    w.turns.set(KEY, 2);
    await w.links.visit(KEY, NOW);
    await w.links.revoke(KEY, NOW);
    await w.links.revoke(KEY, LATER);
    expect(await w.links.find(KEY)).toMatchObject({ revoked: true, used: 3, firstSeenAt: NOW.toISOString() });
    expect(w.states.get(KEY)?.revokedAt).toBe(NOW.toISOString());
    expect(w.turns.get(KEY)).toBe(2);
    expect(w.control.kvWrites).toBe(0);
    expect("unrevoke" in w.links).toBe(false);
    await expect(w.links.revoke("invite:none", NOW)).rejects.toMatchObject({ code: "INVITE_NOT_FOUND", status: 404 });
  });

  it("기록 지우기: 회수 -> 줄 비우기 -> 채팅 기록 순서이고, 방문 시각과 동의는 남긴다", async () => {
    const w = inviteWorld([reviewer()]);
    await w.links.visit(KEY, NOW);
    await w.links.consent(KEY, ["transfer", "records"], NOW);
    w.setUsed(KEY, 5);
    w.turns.set(KEY, 3);
    w.calls.length = 0;
    expect(await w.links.erase(KEY, LATER)).toEqual({ chatTurns: 3 });
    expect(w.calls.slice(0, 3)).toEqual(["revoke", "reset", `removeTurns:${KEY}`]);
    expect(await w.links.find(KEY)).toMatchObject({
      revoked: true,
      used: 0,
      firstSeenAt: NOW.toISOString(),
      consent: { transferAt: NOW.toISOString(), recordsAt: NOW.toISOString() },
    });
    expect(w.records.has(KEY)).toBe(true);
    expect(w.control.kvWrites).toBe(0);
  });

  it("회수하지 못하면(상태 장애) 아무것도 지우지 않고 503 이다", async () => {
    const w = inviteWorld([reviewer()]);
    w.turns.set(KEY, 3);
    w.control.down = true;
    await expect(w.links.erase(KEY, NOW)).rejects.toMatchObject({ code: "INVITE_STATE_UNAVAILABLE", status: 503 });
    expect(w.turns.get(KEY)).toBe(3);
    expect(w.calls).not.toContain(`removeTurns:${KEY}`);
  });

  it("초대 레코드까지 지우기: KV 레코드를 지운 것을 본 뒤에 상태를 지운다. 회수만 남겼다가 알람이 모두 지운다", async () => {
    const w = inviteWorld([reviewer()]);
    await w.links.visit(KEY, NOW);
    await w.links.consent(KEY, ["transfer", "records"], NOW);
    w.turns.set(KEY, 1);
    expect(await w.links.remove(KEY, LATER)).toEqual({ chatTurns: 1, recordRemoved: true });
    expect(w.records.has(KEY)).toBe(false);
    expect(w.states.get(KEY)).toEqual({ revokedAt: LATER.toISOString(), erasing: true });
    expect(w.calls.indexOf("erase")).toBeGreaterThan(w.calls.indexOf("revoke"));
    w.finishErase(KEY);
    expect(w.states.has(KEY)).toBe(false);
  });

  it("지운 직후 KV 레코드가 다른 곳에서 아직 보여도 예전 쿠키로 확인, 동의, 턴이 다시 열리지 않는다 (리뷰 2)", async () => {
    const record = reviewer({ consent: { transferAt: "2026-12-02T00:00:00.000Z", recordsAt: "2026-12-02T00:00:00.000Z" } });
    const w = inviteWorld([record]);
    w.setUsed(KEY, 3);
    await w.links.remove(KEY, NOW);
    // 지운 레코드가 다른 곳에서 아직 보이는 상황
    w.records.set(KEY, record);
    await expect(w.links.visit(KEY, LATER)).rejects.toMatchObject({ code: "INVITE_REVOKED" });
    await expect(w.links.consent(KEY, ["transfer"], LATER)).rejects.toMatchObject({ code: "INVITE_REVOKED" });
    const link = await w.links.find(KEY);
    expect(link).toMatchObject({ revoked: true, used: 0 });
    const gate = await w.gate.acquire(KEY, LATER);
    if (!gate.ok) throw new Error("줄에 서지 못했다");
    expect(await w.links.countTurn(link!, gate.lease)).toEqual({ ok: false, reason: "revoked" });
    expect(w.states.get(KEY)?.visit).toBeUndefined();
  });

  it("KV 레코드가 지워진 것을 보지 못하면 상태(회수)를 남긴다. 다시 지우면 레코드가 없어도 상태를 지운다", async () => {
    const w = inviteWorld([reviewer()]);
    const remove = w.directory.remove;
    w.directory.remove = async () => undefined;
    expect(await w.links.remove(KEY, NOW)).toEqual({ chatTurns: 0, recordRemoved: false });
    expect(w.states.get(KEY)?.revokedAt).toBe(NOW.toISOString());
    expect(w.calls).not.toContain("erase");
    // KV 삭제가 늦게 반영된 뒤 다시 지운다
    w.directory.remove = remove;
    await w.directory.remove(KEY);
    expect(await w.links.remove(KEY, LATER)).toEqual({ chatTurns: 0, recordRemoved: true });
    expect(w.states.get(KEY)).toEqual({ revokedAt: NOW.toISOString(), erasing: true });
    w.finishErase(KEY);
    expect(w.states.has(KEY)).toBe(false);
  });

  it("목록은 레코드와 상태를 합친다", async () => {
    const w = inviteWorld([reviewer(), reviewer({ key: "invite:other", revoked: true })]);
    w.setUsed(KEY, 2);
    const list = await w.links.list();
    expect(list.map((l) => [l.key, l.used, l.revoked])).toEqual([
      [KEY, 2, false],
      ["invite:other", 0, true],
    ]);
  });
});

describe("열람 등급 (C9K-503)", () => {
  it("find, visit, list 가 레코드의 등급을 돌려준다. 등급이 없는 기존 레코드는 포트폴리오다", async () => {
    const w = inviteWorld([reviewer({ accessLevel: "sensitive" }), reviewer({ key: "invite:legacy" })]);
    expect((await w.links.find(KEY))?.accessLevel).toBe("sensitive");
    expect((await w.links.visit(KEY, NOW)).link.accessLevel).toBe("sensitive");
    expect((await w.links.find("invite:legacy"))?.accessLevel).toBe("portfolio");
    expect((await w.links.list()).map((l) => [l.key, l.accessLevel])).toEqual([
      [KEY, "sensitive"],
      ["invite:legacy", "portfolio"],
    ]);
  });

  it("상태에 닿지 못해도 등급은 레코드에서 온다", async () => {
    const w = inviteWorld([reviewer({ accessLevel: "sensitive" })]);
    w.control.down = true;
    expect((await w.links.visit(KEY, NOW)).link.accessLevel).toBe("sensitive");
  });
});
