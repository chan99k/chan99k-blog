import { describe, expect, it } from "vitest";
import type {
  ChatGateAdmin,
  ChatRecordAdmin,
  InviteClosure,
  InviteClosureKind,
  InviteTokenReader,
  KeyStore,
  UsageAdmin,
  UsageCounter,
} from "../../src/application/ports";
import { recordChatConsent } from "../../src/application/usecases/ChatConsent";
import { eraseInviteRecords, removeInvite } from "../../src/application/usecases/EraseInviteRecords";
import { honorInviteClosure } from "../../src/application/usecases/InviteClosure";
import { verifyInvite } from "../../src/application/usecases/VerifyInvite";
import type { KeyRecord, ReviewerKeyRecord } from "../../src/domain/access/KeyRecord";
import type { AppError } from "../../src/errors";

/**
 * KV 되살아남(M2, C9K-471). 회수나 삭제와 거의 같은 순간에 레코드를 읽어 얹어 쓴 요청(방문 기록, 동의)이
 * 회수를 지우거나 지운 레코드를 되살리지 않는지 본다. 경쟁은 저장소의 save 에 끼어드는 훅으로 재현한다
 */

const KEY = "invite:race";
const NOW = new Date("2026-12-04T03:00:00.000Z");

const invite = (over: Partial<ReviewerKeyRecord> = {}): ReviewerKeyRecord => ({
  role: "reviewer",
  key: KEY,
  tier: "sonnet",
  company: "acme",
  totalLimit: 15,
  expiresAt: "2026-12-20T00:00:00.000Z",
  issuedAt: "2026-11-30T00:00:00.000Z",
  firstSeenAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

function world(record: ReviewerKeyRecord) {
  const records = new Map<string, KeyRecord>([[record.key, record]]);
  const marks = new Map<string, InviteClosureKind>();
  /** 다음 save 직전에 한 번 돈다. 운영자의 지우기가 그 사이에 끼어든 상황이다 */
  let beforeNextSave: (() => Promise<void>) | null = null;
  const keys: KeyStore = {
    find: async (k) => records.get(k) ?? null,
    save: async (r) => {
      const hook = beforeNextSave;
      beforeNextSave = null;
      if (hook) await hook();
      records.set(r.key, r);
    },
  };
  const closure: InviteClosure = {
    read: async (k) => marks.get(k) ?? null,
    mark: async (k, kind) => {
      if (marks.get(k) !== "removed") marks.set(k, kind);
    },
  };
  const directory = { remove: async (k: string) => void records.delete(k) };
  const usage: UsageCounter = { read: async () => ({ total: 0 }), consume: async () => "r", release: async () => undefined };
  const tokens: InviteTokenReader = { read: async () => KEY };
  const chatRecords: ChatRecordAdmin = { listTurns: async () => [], listUnanswered: async () => [], removeTurns: async () => 0 };
  const usageAdmin: UsageAdmin = { clear: async () => 0 };
  const gate: ChatGateAdmin = { used: async () => 0, reset: async () => undefined };
  const ops = { keys, chatRecords, usageAdmin, gate, closure, invites: { list: async () => [], ...directory } };
  return {
    records,
    marks,
    keys,
    closure,
    inviteClosure: { marks: closure, directory },
    usage,
    tokens,
    ops,
    interleave: (fn: () => Promise<void>) => {
      beforeNextSave = fn;
    },
  };
}

async function rejection(p: Promise<unknown>): Promise<AppError> {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error("거절되지 않았다");
}

describe("honorInviteClosure", () => {
  it("revoked 표시가 있으면 레코드를 읽어 revoked:true 를 얹는다(방문 기록은 남는다)", async () => {
    const w = world(invite({ lastSeenAt: "2026-12-03T00:00:00.000Z" }));
    w.marks.set(KEY, "revoked");
    expect(await honorInviteClosure({ keys: w.keys, closure: w.inviteClosure }, KEY)).toBe("revoked");
    expect(w.records.get(KEY)).toEqual(invite({ lastSeenAt: "2026-12-03T00:00:00.000Z", revoked: true }));
  });

  it("removed 표시가 있으면 레코드를 지운다", async () => {
    const w = world(invite());
    w.marks.set(KEY, "removed");
    expect(await honorInviteClosure({ keys: w.keys, closure: w.inviteClosure }, KEY)).toBe("removed");
    expect(w.records.has(KEY)).toBe(false);
  });

  it("표시가 없거나 읽지 못하거나 포트가 없으면 아무것도 하지 않는다", async () => {
    const w = world(invite());
    expect(await honorInviteClosure({ keys: w.keys, closure: w.inviteClosure }, KEY)).toBeNull();
    const failing = { marks: { ...w.closure, read: async () => Promise.reject(new Error("DO 실패")) }, directory: w.inviteClosure.directory };
    w.marks.set(KEY, "revoked");
    expect(await honorInviteClosure({ keys: w.keys, closure: failing }, KEY)).toBeNull();
    expect(await honorInviteClosure({ keys: w.keys }, KEY)).toBeNull();
    expect(w.records.get(KEY)).toEqual(invite());
  });
});

describe("회수와 겹친 쓰기가 회수를 지우지 않는다 (M2)", () => {
  it("초대 확인이 회수 전 레코드를 읽고, 운영자가 회수한 뒤에 방문 기록을 써도 회수가 남고 403 이다", async () => {
    const w = world(invite());
    // 초대 확인이 레코드를 읽은 뒤, 방문 기록을 쓰기 직전에 운영자의 지우기가 끝난다
    w.interleave(async () => {
      await eraseInviteRecords(w.ops, { keyId: KEY });
    });
    const e = await rejection(
      verifyInvite({ keys: w.keys, invites: w.tokens, usage: w.usage, inviteClosure: w.inviteClosure }, "t", NOW),
    );
    expect([e.code, e.status]).toEqual(["INVITE_REVOKED", 403]);
    expect((w.records.get(KEY) as ReviewerKeyRecord).revoked).toBe(true);
    // 방문 기록은 그대로다
    expect((w.records.get(KEY) as ReviewerKeyRecord).lastSeenAt).toBe(NOW.toISOString());
  });

  it("표시가 없으면(로컬 런타임) 예전처럼 회수가 덮인다. 보호는 표시에 기댄다", async () => {
    const w = world(invite());
    w.interleave(async () => {
      await eraseInviteRecords({ ...w.ops, closure: undefined }, { keyId: KEY });
    });
    await verifyInvite({ keys: w.keys, invites: w.tokens, usage: w.usage }, "t", NOW);
    expect((w.records.get(KEY) as ReviewerKeyRecord).revoked).toBeUndefined();
  });

  it("동의 기록이 회수와 겹쳐도 회수가 남고 403 이다", async () => {
    const w = world(invite());
    w.interleave(async () => {
      await eraseInviteRecords(w.ops, { keyId: KEY });
    });
    const e = await rejection(
      recordChatConsent(
        { keys: w.keys, usage: w.usage, inviteClosure: w.inviteClosure },
        { key: KEY, items: ["transfer", "records"], now: NOW },
      ),
    );
    expect([e.code, e.status]).toEqual(["INVITE_REVOKED", 403]);
    expect((w.records.get(KEY) as ReviewerKeyRecord).revoked).toBe(true);
  });

  it("초대 레코드 삭제와 겹친 방문 기록은 레코드를 다시 지우고 401 이다", async () => {
    const w = world(invite());
    w.interleave(async () => {
      await removeInvite(w.ops, { keyId: KEY });
    });
    const e = await rejection(
      verifyInvite({ keys: w.keys, invites: w.tokens, usage: w.usage, inviteClosure: w.inviteClosure }, "t", NOW),
    );
    expect([e.code, e.status]).toEqual(["INVALID_INVITE", 401]);
    expect(w.records.has(KEY)).toBe(false);
  });

  it("지우기는 회수를 쓰기 전에 표시를 남기고, 삭제는 removed 로 덮는다", async () => {
    const w = world(invite());
    const order: string[] = [];
    const keys: KeyStore = {
      find: w.keys.find,
      save: async (r) => (order.push(`save:${(r as ReviewerKeyRecord).revoked ? "revoked" : "open"}`), w.keys.save(r)),
    };
    const closure: InviteClosure = { ...w.closure, mark: async (k, kind) => (order.push(`mark:${kind}`), w.closure.mark(k, kind)) };
    await removeInvite({ ...w.ops, keys, closure }, { keyId: KEY });
    expect(order[0]).toBe("mark:revoked");
    expect(order[1]).toBe("save:revoked");
    expect(order).toContain("mark:removed");
    expect(w.marks.get(KEY)).toBe("removed");
  });

  it("표시를 남기지 못해도 지우기는 예전처럼 한다", async () => {
    const w = world(invite());
    const closure: InviteClosure = { ...w.closure, mark: async () => Promise.reject(new Error("DO 실패")) };
    const result = await eraseInviteRecords({ ...w.ops, closure }, { keyId: KEY });
    expect(result.revoked).toBe(true);
  });
});
