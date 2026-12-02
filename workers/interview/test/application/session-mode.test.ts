import { describe, expect, it } from "vitest";
import { startSession } from "../../src/application/usecases/StartSession";
import type { Session } from "../../src/domain/interview/Session";
import type { SessionStore } from "../../src/application/ports";

function inMemorySessionStore(): SessionStore & { saveCalls: number } {
  const store = new Map<string, Session>();
  return {
    saveCalls: 0,
    async find(sessionId) {
      return store.get(sessionId) ?? null;
    },
    async save(session) {
      this.saveCalls++;
      store.set(session.sessionId, session);
    },
    async remove(sessionId) {
      store.delete(sessionId);
    },
  };
}

describe("startSession mode", () => {
  it("mode 생략 시 standard로 확정되고 세션이 한 번 저장된다", async () => {
    const sessions = inMemorySessionStore();
    const result = await startSession(
      { sessions },
      { key: "k1", now: new Date(), sessionId: "s1" },
    );

    expect(result.mode).toBe("standard");
    expect(sessions.saveCalls).toBe(1);
  });

  it("mode: deep 이 그대로 확정된다", async () => {
    const sessions = inMemorySessionStore();
    const result = await startSession(
      { sessions },
      { key: "k1", now: new Date(), sessionId: "s2", mode: "deep" },
    );

    expect(result.mode).toBe("deep");
  });
});
