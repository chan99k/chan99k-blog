import { describe, it, expect } from "vitest";
import { answerTurn } from "../../src/application/usecases/AnswerTurn";
import { newSession } from "../../src/domain/interview/Session";
import type { BudgetLedger, CorpusReader, InterviewerModel, SessionStore } from "../../src/application/ports";
import type { Session } from "../../src/domain/interview/Session";

const KEY = "owner:x";
const SESSION_ID = "s1";
const NOW = new Date("2026-10-27T00:00:00.000Z");

function inMemorySessionStore(initial: Session): SessionStore & { saved: Session[] } {
  const store = new Map<string, Session>([[initial.sessionId, initial]]);
  return {
    saved: [],
    async find(sessionId) {
      return store.get(sessionId) ?? null;
    },
    async save(session) {
      store.set(session.sessionId, session);
      this.saved.push(session);
    },
  };
}

function stubBudget(): BudgetLedger {
  return { spent: async () => 0, accrue: async () => undefined };
}

function stubCorpus(): CorpusReader {
  return {
    persona: async () => "너는 면접관이다",
    publishedPosts: async () => [],
    publishedSlugs: async () => [],
    post: async () => null,
  };
}

function scriptedModel(reply: string): InterviewerModel {
  return {
    stream: async () =>
      (async function* () {
        yield reply;
      })(),
  };
}

describe("answerTurn - 세션 이벤트 로그", () => {
  it("한 턴이 끝나면 answered 다음 replied가 쌓이고 turnCount가 replied 개수와 같다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model: scriptedModel("답") };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "질문에 대한 답",
      now: NOW,
    });

    let full = "";
    for await (const chunk of stream) full += chunk;
    await onComplete(full);

    const saved = await sessions.find(SESSION_ID);
    expect(saved?.turnCount).toBe(1);
    const events = saved?.events ?? [];
    expect(events.map((e) => e.type)).toEqual(["started", "answered", "replied"]);
    expect(events.filter((e) => e.type === "replied")).toHaveLength(saved?.turnCount ?? -1);
  });

  it("두 턴을 거치면 이벤트가 순서대로 누적된다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const deps = {
      sessions,
      budget: stubBudget(),
      corpus: stubCorpus(),
      model: scriptedModel("답"),
    };

    const first = await answerTurn(deps, { key: KEY, sessionId: SESSION_ID, content: "첫 질문 답", now: NOW });
    let f1 = "";
    for await (const c of first.stream) f1 += c;
    await first.onComplete(f1);

    const second = await answerTurn(deps, { key: KEY, sessionId: SESSION_ID, content: "둘째 질문 답", now: NOW });
    let f2 = "";
    for await (const c of second.stream) f2 += c;
    await second.onComplete(f2);

    const saved = await sessions.find(SESSION_ID);
    expect(saved?.turnCount).toBe(2);
    expect((saved?.events ?? []).map((e) => e.type)).toEqual([
      "started",
      "answered",
      "replied",
      "answered",
      "replied",
    ]);
  });
});
