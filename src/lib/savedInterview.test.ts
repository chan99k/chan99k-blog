import { describe, it, expect } from "vitest";
import {
  clearSavedInterview,
  isClosingReport,
  parseSavedInterview,
  readSavedRaw,
  readSavedTurns,
  saveInterview,
  saveTurns,
  SAVED_INTERVIEW_KEY,
  SAVED_TURNS_KEY,
  type StorageLike,
} from "./savedInterview";

function createMapStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
}

describe("savedInterview", () => {
  it("저장한 대화를 그대로 읽어 온다", () => {
    const storage = createMapStorage();
    const saved = { sessionId: "s1", messages: [{ role: "user" as const, content: "hi" }] };
    saveInterview(storage, saved);
    const result = parseSavedInterview(readSavedRaw(storage));
    expect(result).toEqual(saved);
  });

  it("저장분이 없으면 null", () => {
    const storage = createMapStorage();
    expect(readSavedRaw(storage)).toBeNull();
    expect(parseSavedInterview(null)).toBeNull();
  });

  it("JSON 이 깨졌으면 null", () => {
    const storage = createMapStorage();
    storage.setItem(SAVED_INTERVIEW_KEY, "{");
    expect(parseSavedInterview(readSavedRaw(storage))).toBeNull();
  });

  it("sessionId 가 없거나 문자열이 아니거나 비어 있으면 null", () => {
    expect(parseSavedInterview(JSON.stringify({ messages: [] }))).toBeNull();
    expect(parseSavedInterview(JSON.stringify({ sessionId: 1, messages: [] }))).toBeNull();
    expect(parseSavedInterview(JSON.stringify({ sessionId: "", messages: [] }))).toBeNull();
  });

  it("messages 가 배열이 아니면 null", () => {
    expect(
      parseSavedInterview(JSON.stringify({ sessionId: "s1", messages: "nope" })),
    ).toBeNull();
  });

  it("최상위나 메시지 원소가 객체가 아니면 null", () => {
    expect(parseSavedInterview(JSON.stringify(null))).toBeNull();
    expect(parseSavedInterview(JSON.stringify(1))).toBeNull();
    expect(
      parseSavedInterview(JSON.stringify({ sessionId: "s1", messages: [null] })),
    ).toBeNull();
  });

  it("role 이나 content 모양이 다르면 null", () => {
    expect(
      parseSavedInterview(
        JSON.stringify({ sessionId: "s1", messages: [{ role: "system", content: "x" }] }),
      ),
    ).toBeNull();
    expect(
      parseSavedInterview(
        JSON.stringify({ sessionId: "s1", messages: [{ role: "user", content: 1 }] }),
      ),
    ).toBeNull();
  });

  it("여분 필드는 버린다", () => {
    const result = parseSavedInterview(
      JSON.stringify({
        sessionId: "s1",
        messages: [{ role: "user", content: "hi", extra: "drop me" }],
        extra: "drop me",
      }),
    );
    expect(result).toStrictEqual({
      sessionId: "s1",
      messages: [{ role: "user", content: "hi" }],
    });
  });

  it("clear 는 저장분을 지운다", () => {
    const storage = createMapStorage();
    saveInterview(storage, { sessionId: "s1", messages: [] });
    clearSavedInterview(storage);
    expect(readSavedRaw(storage)).toBeNull();
  });

  it("저장소가 던져도 밖으로 던지지 않는다", () => {
    const storage = createThrowingStorage();
    expect(() => saveInterview(storage, { sessionId: "s1", messages: [] })).not.toThrow();
    expect(() => clearSavedInterview(storage)).not.toThrow();
    expect(readSavedRaw(storage)).toBeNull();
  });

  it("저장소가 없으면(null) 아무것도 하지 않는다", () => {
    expect(() => saveInterview(null, { sessionId: "s1", messages: [] })).not.toThrow();
    expect(() => clearSavedInterview(null)).not.toThrow();
    expect(readSavedRaw(null)).toBeNull();
  });

  it("저장한 남은 횟수를 그대로 읽어 온다", () => {
    const storage = createMapStorage();
    for (const turns of [3, 0]) {
      saveTurns(storage, turns);
      expect(readSavedTurns(storage)).toBe(turns);
    }
  });

  it("남은 횟수 저장분이 없거나 깨졌으면 null", () => {
    const storage = createMapStorage();
    expect(readSavedTurns(storage)).toBeNull();
    storage.setItem(SAVED_TURNS_KEY, "x");
    expect(readSavedTurns(storage)).toBeNull();
  });

  it("대화를 지워도 남은 횟수는 남는다", () => {
    const storage = createMapStorage();
    saveInterview(storage, { sessionId: "s1", messages: [] });
    saveTurns(storage, 2);
    clearSavedInterview(storage);
    expect(readSavedTurns(storage)).toBe(2);
  });

  it("남은 횟수도 저장소가 던지거나 없으면 조용히 넘어간다", () => {
    const throwing = createThrowingStorage();
    expect(() => saveTurns(throwing, 1)).not.toThrow();
    expect(readSavedTurns(throwing)).toBeNull();
    expect(() => saveTurns(null, 1)).not.toThrow();
    expect(readSavedTurns(null)).toBeNull();
  });

  it("닫힌 대화와 리포트를 저장하고 그대로 읽어 온다", () => {
    const storage = createMapStorage();
    const report = { summary: "요약", strengths: "강점", weaknesses: "약점", next: "다음" };
    const saved = {
      sessionId: "s1",
      messages: [{ role: "user" as const, content: "hi" }],
      ended: true as const,
      report,
    };
    saveInterview(storage, saved);
    const result = parseSavedInterview(readSavedRaw(storage));
    expect(result).toStrictEqual(saved);
  });

  it("닫혔는데 리포트가 null 이면 report null 로 읽어 온다", () => {
    const storage = createMapStorage();
    const saved = { sessionId: "s1", messages: [], ended: true as const, report: null };
    saveInterview(storage, saved);
    const result = parseSavedInterview(readSavedRaw(storage));
    expect(result).toStrictEqual(saved);
  });

  it("닫히지 않은 대화는 ended 와 report 를 쓰지 않는다", () => {
    const storage = createMapStorage();
    saveInterview(storage, { sessionId: "s1", messages: [] });
    const raw = readSavedRaw(storage);
    const parsed = JSON.parse(raw!);
    expect("ended" in parsed).toBe(false);
    expect("report" in parsed).toBe(false);
  });

  it.each([
    ["ended 가 false", { sessionId: "s1", messages: [], ended: false }],
    ["ended 가 \"yes\"", { sessionId: "s1", messages: [], ended: "yes" }],
    ["ended true + report 키 없음", { sessionId: "s1", messages: [], ended: true }],
    [
      "ended true + report 가 문자열",
      { sessionId: "s1", messages: [], ended: true, report: "oops" },
    ],
    [
      "ended true + report 필드 누락(next 없음)",
      {
        sessionId: "s1",
        messages: [],
        ended: true,
        report: { summary: "s", strengths: "a", weaknesses: "b" },
      },
    ],
    [
      "ended true + report 필드가 숫자",
      {
        sessionId: "s1",
        messages: [],
        ended: true,
        report: { summary: "s", strengths: "a", weaknesses: "b", next: 1 },
      },
    ],
  ])("닫힘 모양이 다르면 null: %s", (_label, value) => {
    expect(parseSavedInterview(JSON.stringify(value))).toBeNull();
  });

  it("리포트의 여분 필드는 버린다", () => {
    const result = parseSavedInterview(
      JSON.stringify({
        sessionId: "s1",
        messages: [],
        ended: true,
        report: {
          summary: "요약",
          strengths: "강점",
          weaknesses: "약점",
          next: "다음",
          extra: "drop me",
        },
      }),
    );
    expect(result).toStrictEqual({
      sessionId: "s1",
      messages: [],
      ended: true,
      report: { summary: "요약", strengths: "강점", weaknesses: "약점", next: "다음" },
    });
  });
});

describe("isClosingReport", () => {
  it("네 필드가 모두 문자열이면 true", () => {
    expect(
      isClosingReport({ summary: "a", strengths: "b", weaknesses: "c", next: "d" }),
    ).toBe(true);
  });

  it("null, 배열, 필드 누락, 문자열이 아닌 필드는 false", () => {
    expect(isClosingReport(null)).toBe(false);
    expect(isClosingReport(["a", "b", "c", "d"])).toBe(false);
    expect(isClosingReport({ summary: "a", strengths: "b", weaknesses: "c" })).toBe(false);
    expect(
      isClosingReport({ summary: "a", strengths: "b", weaknesses: "c", next: 1 }),
    ).toBe(false);
  });
});
