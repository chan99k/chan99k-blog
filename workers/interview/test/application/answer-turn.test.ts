import { describe, it, expect } from "vitest";
import { answerTurn } from "../../src/application/usecases/AnswerTurn";
import { newSession } from "../../src/domain/interview/Session";
import { isEnded, withAssistantMessage, withConclusion, withUserMessage } from "../../src/domain/interview/Session";
import type { BudgetLedger, CorpusReader, InterviewerModel, SessionStore } from "../../src/application/ports";
import type { Session } from "../../src/domain/interview/Session";
import { REPORT_FORMAT_SECTION, CLOSING_DIRECTIVE } from "../../src/domain/interview/ClosingReport";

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
    async remove(sessionId) {
      store.delete(sessionId);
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

describe("answerTurn - 면접 마무리", () => {
  const REPORT_TAIL =
    "마무리 피드백\n\n<report><summary>요약</summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>다음</next></report>";

  function recordingModel(reply: string): InterviewerModel & { systems: string[] } {
    const systems: string[] = [];
    return {
      systems,
      stream: async (request) => {
        systems.push(request.system);
        return (async function* () {
          yield reply;
        })();
      },
    };
  }

  function failingModel(): InterviewerModel {
    return {
      stream: async () => {
        throw new Error("모델을 부르면 안 되는 경로다");
      },
    };
  }

  function endedSession(): Session {
    const started = newSession(SESSION_ID, KEY, NOW.toISOString());
    const answered = withUserMessage(started, "이전 답", NOW.toISOString());
    const replied = withAssistantMessage(answered, "이전 응답", NOW.toISOString());
    return withConclusion(replied, NOW.toISOString());
  }

  it("닫힌 세션에 답하면 SESSION_ENDED 409로 거절하고 모델을 부르지 않는다", async () => {
    const session = endedSession();
    const sessions = inMemorySessionStore(session);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model: failingModel() };

    await expect(
      answerTurn(deps, { key: KEY, sessionId: SESSION_ID, content: "답", now: NOW }),
    ).rejects.toMatchObject({ code: "SESSION_ENDED", status: 409 });
    expect(sessions.saved).toHaveLength(0);
  });

  it("기본 면접 프롬프트에 종료 리포트 형식 절이 붙는다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const model = recordingModel("답");
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining: 3,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    await onComplete(full);

    expect(model.systems[0].endsWith(REPORT_FORMAT_SECTION)).toBe(true);
    expect(model.systems[0]).not.toContain(CLOSING_DIRECTIVE);
  });

  it("마지막 턴(turnsRemaining 0)이면 형식 절 뒤에 마무리 지시문을 붙인다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const model = recordingModel("답");
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining: 0,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    await onComplete(full);

    const system = model.systems[0];
    expect(system.endsWith(CLOSING_DIRECTIVE)).toBe(true);
    expect(system.indexOf(REPORT_FORMAT_SECTION)).toBeLessThan(system.indexOf(CLOSING_DIRECTIVE));
  });

  it.each([
    ["넘기지 않으면", undefined],
    ["null 이면", null],
  ])("turnsRemaining 을 %s 마무리 지시문을 붙이지 않는다", async (_label, turnsRemaining) => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const model = recordingModel("답");
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    await onComplete(full);

    expect(model.systems[0]).not.toContain(CLOSING_DIRECTIVE);
  });

  it("리포트 꼬리가 있으면 owner(null)라도 닫고 리포트를 돌려준다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model: scriptedModel(REPORT_TAIL) };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    const result = await onComplete(full);

    expect(result).toMatchObject({
      ended: true,
      report: { summary: "요약", strengths: "강점", weaknesses: "약점", next: "다음" },
    });
    // 방금 저장한 세션을 돌려준다. 기록으로 옮기는 쪽이 저장소를 다시 읽지 않는다
    expect(result.session).toEqual(sessions.saved.at(-1));

    const saved = await sessions.find(SESSION_ID);
    expect(saved?.messages.at(-1)?.content).toBe("마무리 피드백");
    expect((saved?.events ?? []).slice(-2).map((e) => e.type)).toEqual(["replied", "concluded"]);
    expect(saved?.turnCount).toBe(1);
    expect(isEnded(saved as Session)).toBe(true);
  });

  it("리포트가 없고 마지막 턴이 아니면 닫지 않는다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model: scriptedModel("답") };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining: 2,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    const result = await onComplete(full);

    expect(result).toMatchObject({ ended: false, report: null });
    const saved = await sessions.find(SESSION_ID);
    expect(saved?.messages.at(-1)?.content).toBe(full);
    expect(isEnded(saved as Session)).toBe(false);
  });

  it("마지막 턴이면 리포트가 없어도 닫는다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model: scriptedModel("답") };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining: 0,
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    const result = await onComplete(full);

    expect(result).toMatchObject({ ended: true, report: null });
    const saved = await sessions.find(SESSION_ID);
    expect(saved?.turnCount).toBe(1);
    expect(isEnded(saved as Session)).toBe(true);
  });

  it("오늘의 질문(promptFor)은 형식 절도 지시문도 붙이지 않고 리포트로 닫지 않는다", async () => {
    const session = newSession(SESSION_ID, KEY, NOW.toISOString());
    const sessions = inMemorySessionStore(session);
    const model = recordingModel(REPORT_TAIL);
    const deps = { sessions, budget: stubBudget(), corpus: stubCorpus(), model };

    const { stream, onComplete } = await answerTurn(deps, {
      key: KEY,
      sessionId: SESSION_ID,
      content: "답",
      now: NOW,
      turnsRemaining: 0,
      promptFor: async () => "DRILL",
    });
    let full = "";
    for await (const chunk of stream) full += chunk;
    const result = await onComplete(full);

    expect(model.systems[0]).toBe("DRILL");
    expect(result).toMatchObject({ ended: false, report: null });
    const saved = await sessions.find(SESSION_ID);
    expect(saved?.messages.at(-1)?.content).toBe(full);
    expect(isEnded(saved as Session)).toBe(false);
  });
});
