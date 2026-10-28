import { describe, it, expect } from "vitest";
import {
  decide,
  nextState,
  replay,
  type SessionEvent,
  type SessionState,
} from "../src/domain/interview/SessionLifecycle";
import {
  isEnded,
  newSession,
  withAssistantMessage,
  withConclusion,
  withUserMessage,
} from "../src/domain/interview/Session";
import { INTERVIEW_ERROR_CODES, isInterviewErrorCode } from "../src/domain/ErrorCode";

const at = (s: string) => `2026-10-${s}T00:00:00.000Z`;
const ev = (type: SessionEvent["type"], day: string): SessionEvent => ({ type, at: at(day) });

describe("nextState - concluded", () => {
  it("open + concluded -> ended", () => {
    expect(nextState("open", "concluded")).toBe("ended");
  });

  it.each<[SessionState, SessionEvent["type"]]>([
    ["replying", "concluded"],
    ["ended", "concluded"],
    ["expired", "concluded"],
  ])("%s + %s -> null", (state, event) => {
    expect(nextState(state, event)).toBeNull();
  });
});

describe("replay - concluded", () => {
  it("started, answered, replied, concluded -> state ended, turns 1", () => {
    const snap = replay([
      ev("started", "01"),
      ev("answered", "02"),
      ev("replied", "03"),
      ev("concluded", "04"),
    ]);
    expect(snap.state).toBe("ended");
    expect(snap.turns).toBe(1);
  });

  it("started, answered, replied, concluded, answered -> 던진다", () => {
    expect(() =>
      replay([
        ev("started", "01"),
        ev("answered", "02"),
        ev("replied", "03"),
        ev("concluded", "04"),
        ev("answered", "05"),
      ]),
    ).toThrow(/허용되지 않습니다/);
  });

  it("started, answered, concluded -> 던진다 (replying 에서 바로 닫지 못한다)", () => {
    expect(() =>
      replay([ev("started", "01"), ev("answered", "02"), ev("concluded", "03")]),
    ).toThrow(/허용되지 않습니다/);
  });
});

describe("decide - conclude", () => {
  it('decide("open", conclude) -> { ok: true, events: [{ type: "concluded", at }] }', () => {
    const result = decide("open", { type: "conclude", at: at("01") });
    expect(result).toEqual({ ok: true, events: [{ type: "concluded", at: at("01") }] });
  });

  it('decide("replying", conclude).ok === false', () => {
    expect(decide("replying", { type: "conclude", at: at("01") }).ok).toBe(false);
  });
});

describe("withConclusion", () => {
  it("newSession -> withUserMessage -> withAssistantMessage -> withConclusion 결과의 isEnded가 true, messages와 turnCount는 withConclusion 전과 같다", () => {
    const session = newSession("s1", "k1", at("01"));
    const asked = withUserMessage(session, "답변", at("02"));
    const replied = withAssistantMessage(asked, "응답", at("03"));
    const concluded = withConclusion(replied, at("04"));

    expect(isEnded(concluded)).toBe(true);
    expect(concluded.messages).toEqual(replied.messages);
    expect(concluded.turnCount).toBe(replied.turnCount);
  });
});

describe("isEnded", () => {
  it("newSession은 false다", () => {
    const session = newSession("s1", "k1", at("01"));
    expect(isEnded(session)).toBe(false);
  });

  it("events 없는 legacy 세션은 false다", () => {
    const legacy = {
      sessionId: "s1",
      key: "k1",
      phase: 1,
      turnCount: 3,
      messages: [],
      startedAt: at("01"),
    };
    expect(isEnded(legacy)).toBe(false);
  });

  it("started+exhausted 세션은 true다", () => {
    const session = {
      sessionId: "s1",
      key: "k1",
      phase: 1,
      turnCount: 0,
      messages: [],
      startedAt: at("01"),
      events: [ev("started", "01"), ev("exhausted", "02")],
    };
    expect(isEnded(session)).toBe(true);
  });
});

describe("SESSION_ENDED 에러 코드", () => {
  it("INTERVIEW_ERROR_CODES에 있고 isInterviewErrorCode가 true다", () => {
    expect(INTERVIEW_ERROR_CODES).toContain("SESSION_ENDED");
    expect(isInterviewErrorCode("SESSION_ENDED")).toBe(true);
  });
});
