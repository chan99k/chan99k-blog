import { describe, it, expect } from "vitest";
import {
  decide,
  nextState,
  replay,
  SESSION_STATES,
  type SessionEvent,
  type SessionState,
} from "../src/domain/interview/SessionLifecycle";
import { newSession, replaySession, withAssistantMessage, withUserMessage } from "../src/domain/interview/Session";

const at = (s: string) => `2026-10-${s}T00:00:00.000Z`;
const ev = (type: SessionEvent["type"], day: string): SessionEvent => ({ type, at: at(day) });

describe("nextState - 허용된 전이", () => {
  it.each<[SessionState, SessionEvent["type"], SessionState]>([
    ["open", "answered", "replying"],
    ["open", "exhausted", "ended"],
    ["open", "expired", "expired"],
    ["replying", "replied", "open"],
    ["replying", "failed", "open"],
  ])("%s + %s -> %s", (state, event, expected) => {
    expect(nextState(state, event)).toBe(expected);
  });
});

describe("nextState - 금지된 전이 (표의 빈 칸 일부)", () => {
  it.each<[SessionState, SessionEvent["type"]]>([
    ["open", "replied"],
    ["open", "failed"],
    ["replying", "answered"],
    ["replying", "exhausted"],
    ["replying", "expired"],
    ["ended", "answered"],
    ["ended", "exhausted"],
    ["expired", "answered"],
  ])("%s + %s -> null", (state, event) => {
    expect(nextState(state, event)).toBeNull();
  });
});

describe("replay", () => {
  it("started 하나만 있으면 open이고 turns는 0이다", () => {
    const snap = replay([ev("started", "01")]);
    expect(snap).toEqual({ state: "open", turns: 0, startedAt: at("01"), lastAt: at("01") });
  });

  it("started -> answered -> replied 한 턴을 접으면 open, turns 1", () => {
    const snap = replay([ev("started", "01"), ev("answered", "02"), ev("replied", "03")]);
    expect(snap.state).toBe("open");
    expect(snap.turns).toBe(1);
    expect(snap.lastAt).toBe(at("03"));
  });

  it("answered -> failed 는 환불되어 open으로 돌아오고 turns는 오르지 않는다 (ADR-041)", () => {
    const snap = replay([ev("started", "01"), ev("answered", "02"), ev("failed", "03")]);
    expect(snap.state).toBe("open");
    expect(snap.turns).toBe(0);
  });

  it("두 턴을 접으면 turns는 replied 개수와 같다", () => {
    const snap = replay([
      ev("started", "01"),
      ev("answered", "02"),
      ev("replied", "03"),
      ev("answered", "04"),
      ev("replied", "05"),
    ]);
    expect(snap.turns).toBe(2);
    expect(snap.state).toBe("open");
  });

  it("open에서 exhausted를 접으면 ended다", () => {
    const snap = replay([ev("started", "01"), ev("exhausted", "02")]);
    expect(snap.state).toBe("ended");
  });

  it("open에서 expired를 접으면 expired다", () => {
    const snap = replay([ev("started", "01"), ev("expired", "02")]);
    expect(snap.state).toBe("expired");
  });

  it("빈 배열은 던진다", () => {
    expect(() => replay([])).toThrow(/이벤트가 없는/);
  });

  it("첫 이벤트가 started가 아니면 던진다", () => {
    expect(() => replay([ev("answered", "01")])).toThrow(/첫 이벤트는 started/);
  });

  it("started가 중간에 다시 나오면 던진다", () => {
    expect(() => replay([ev("started", "01"), ev("started", "02")])).toThrow(/한 번만 허용/);
  });

  it("open에서 replied로 바로 뛰면(표에 없는 전이) 던진다", () => {
    expect(() => replay([ev("started", "01"), ev("replied", "02")])).toThrow(/허용되지 않습니다/);
  });

  it("ended 이후 이벤트가 더 있으면 던진다 (ended는 종단이다)", () => {
    expect(() =>
      replay([ev("started", "01"), ev("exhausted", "02"), ev("answered", "03")]),
    ).toThrow(/허용되지 않습니다/);
  });
});

describe("decide", () => {
  it("현재 상태가 null일 때 start만 허용한다", () => {
    const result = decide(null, { type: "start", at: at("01") });
    expect(result).toEqual({ ok: true, events: [{ type: "started", at: at("01") }] });
  });

  it("이미 시작된 세션에 start를 다시 보내면 에러를 돌려준다(던지지 않는다)", () => {
    const result = decide("open", { type: "start", at: at("01") });
    expect(result.ok).toBe(false);
  });

  it("시작 전 세션에 answer를 보내면 에러를 돌려준다", () => {
    const result = decide(null, { type: "answer", at: at("01") });
    expect(result.ok).toBe(false);
  });

  it("open에서 answer는 허용된다", () => {
    const result = decide("open", { type: "answer", at: at("01") });
    expect(result).toEqual({ ok: true, events: [{ type: "answered", at: at("01") }] });
  });

  it("허용되지 않는 전이는 이벤트를 만들지 않고 에러만 돌려준다", () => {
    const result = decide("ended", { type: "answer", at: at("01") });
    expect(result).toEqual({ ok: false, error: "ended 상태에서 answer는 허용되지 않습니다" });
  });

  it("reply는 replying에서만 허용된다", () => {
    expect(decide("replying", { type: "reply", at: at("01") }).ok).toBe(true);
    expect(decide("open", { type: "reply", at: at("01") }).ok).toBe(false);
  });

  it("fail은 replying에서만 허용되고 open으로 되돌린다 (환불)", () => {
    expect(decide("replying", { type: "fail", at: at("01") }).ok).toBe(true);
    expect(nextState("replying", "failed")).toBe("open");
  });
});

describe("SESSION_STATES", () => {
  it("상태는 4종뿐이다", () => {
    expect(SESSION_STATES).toEqual(["open", "replying", "ended", "expired"]);
  });
});

describe("replaySession - KV 호환 규칙", () => {
  it("events가 없는(마이그레이션 전) 세션은 open 상태, 기존 turnCount로 재구성한다", () => {
    const legacy = {
      sessionId: "s1",
      key: "k1",
      phase: 1,
      turnCount: 3,
      messages: [],
      startedAt: at("01"),
    };
    expect(replaySession(legacy)).toEqual({
      state: "open",
      turns: 3,
      startedAt: at("01"),
      lastAt: at("01"),
    });
  });

  it("events가 있는 세션은 SessionLifecycle.replay로 접은 결과와 같다", () => {
    const session = newSession("s1", "k1", at("01"));
    const asked = withUserMessage(session, "답변", at("02"));
    const replied = withAssistantMessage(asked, "응답", at("03"));

    const snap = replaySession(replied);
    expect(snap.state).toBe("open");
    expect(snap.turns).toBe(1);
    expect(snap.turns).toBe(replied.turnCount);
  });
});
