import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { OwnerKeyRecord } from "../src/domain/access/KeyRecord";
import type { Session } from "../src/domain/interview/Session";
import { addTally, countTally } from "../src/infrastructure/kv/counters";
import { kvKeyStore } from "../src/infrastructure/kv/KvKeyStore";
import { kvSessionStore } from "../src/infrastructure/kv/KvSessionStore";

describe("kv adapters", () => {
  it("returns null for a missing key", async () => {
    expect(await kvKeyStore(env.KEYS).find("nope")).toBeNull();
  });

  it("reviewer 레코드를 왕복 저장한다", async () => {
    const store = kvKeyStore(env.KEYS);
    await env.KEYS.put(
      "invite:a",
      JSON.stringify({
        role: "reviewer", key: "invite:a", tier: "sonnet", company: "회사",
        totalLimit: 15, expiresAt: "2026-09-05T00:00:00Z", issuedAt: "2026-08-15T00:00:00Z",
      }),
    );
    const rec = await store.find("invite:a");
    expect(rec?.role).toBe("reviewer");
    expect(rec && "company" in rec && rec.company).toBe("회사");
  });

  it("owner 레코드를 저장하고 다시 읽는다", async () => {
    const store = kvKeyStore(env.KEYS);
    const owner: OwnerKeyRecord = { role: "owner", key: "owner:x", tier: "sonnet" };
    await store.save(owner);
    expect(await store.find("owner:x")).toEqual(owner);
  });

  it("round-trips a session", async () => {
    const store = kvSessionStore(env.SESSIONS);
    const s: Session = {
      sessionId: "s1", key: "owner:x", phase: 1, turnCount: 0, messages: [], startedAt: "t",
    };
    await store.save(s);
    expect((await store.find("s1"))?.turnCount).toBe(0);
  });

  /**
   * 회귀 방지 — 2026-08-31 실측에서 병렬 20턴이 카운터 1로 기록됐다.
   * 값을 read → +1 → put 하면 동시 요청이 같은 낡은 값을 덮어써 증가가 사라진다.
   * 전역 월 예산(KvBudgetLedger)이 이 집계를 쓴다. 이 테스트가 깨지면 비용 상한(ADR-024)이 다시 새는 것이다.
   * 초대 링크마다의 쓴 턴 수는 KV 를 떠나 InviteState DO 의 카운트로 옮겼다(ADR-049, C9K-501)
   */
  it("동시에 기록해도 집계가 유실되지 않는다 (lost update 방지)", async () => {
    await Promise.all(Array.from({ length: 20 }, () => addTally(env.COUNTERS, "budget:race:", 3600)));
    expect(await countTally(env.COUNTERS, "budget:race:")).toBe(20);
  });

  it("다른 접두사의 키를 함께 세지 않는다 (접두사 격리)", async () => {
    await addTally(env.COUNTERS, "budget:iso-a:", 3600);
    await addTally(env.COUNTERS, "budget:iso-b:", 3600);
    await addTally(env.COUNTERS, "budget:iso-b:", 3600);
    expect(await countTally(env.COUNTERS, "budget:iso-a:")).toBe(1);
    expect(await countTally(env.COUNTERS, "budget:iso-b:")).toBe(2);
  });
});
