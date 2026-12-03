import { describe, it, expect } from "vitest";
import { historyStats, topicCounts, weekStartOf, weeklyCounts } from "../src/domain/interview/HistoryStats";
import { groupByDrillDay } from "../src/domain/drill/DrillDayRecord";
import { newSession, withAssistantMessage, withUserMessage } from "../src/domain/interview/Session";
import {
  belongsTo,
  isIsoTime,
  isKnownRecord,
  isKnownReport,
  recordDamage,
  markDeleted,
  newestFirst,
  sessionRecordOf,
  storedReportOf,
  summarize,
  transcriptOf,
  type SessionRecord,
} from "../src/domain/interview/SessionRecord";
import type { StuckRecord } from "../src/domain/drill/StuckRecord";

const record = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  schemaVersion: 1,
  sessionId: "s1",
  keyId: "owner:x",
  questionId: "java-gc-pause",
  question: "기록할 때의 질문 문장",
  topic: "java",
  startedAt: "2026-12-02T01:00:00.000Z",
  endedAt: "2026-12-02T01:20:00.000Z",
  turnCount: 3,
  hasTranscript: true,
  hasReport: true,
  deletedAt: null,
  ...over,
});

describe("SessionRecord", () => {
  const started = newSession("s1", "owner:x", "2026-12-01T16:30:00.000Z", "질문입니다", "java-gc-pause");
  const session = withAssistantMessage(
    withUserMessage(started, "답", "2026-12-01T16:31:00.000Z"),
    "피드백",
    "2026-12-01T16:32:00.000Z",
  );

  it("세션에서 질문 id, 시작 시각, 턴 수를 옮기고 질문 문장과 주제를 스냅샷으로 담는다", () => {
    const r = sessionRecordOf(session, { endedAt: "2026-12-01T16:32:00.000Z", hasReport: false });
    expect(r).toEqual({
      schemaVersion: 1,
      sessionId: "s1",
      keyId: "owner:x",
      questionId: "java-gc-pause",
      question: "질문입니다",
      topic: "java",
      startedAt: "2026-12-01T16:30:00.000Z",
      endedAt: "2026-12-01T16:32:00.000Z",
      turnCount: 1,
      hasTranscript: true,
      hasReport: false,
      deletedAt: null,
    });
  });

  it("질문 id 가 없는 세션(이 필드 전에 저장된 것)은 questionId 가 null 이고 주제는 unknown 이다", () => {
    const old = newSession("s2", "owner:x", "2026-12-01T16:30:00.000Z", "질문");
    expect(old.questionId).toBeUndefined();
    const r = sessionRecordOf(old, { endedAt: "x", hasReport: false });
    expect(r.questionId).toBeNull();
    expect(r.topic).toBe("unknown");
    expect(r.question).toBe("질문");
  });

  it("질문 문장 없이 id 만 넘기면 세션에 id 를 남기지 않는다", () => {
    expect(newSession("s3", "owner:x", "2026-12-01T16:30:00.000Z", undefined, "java-gc-pause").questionId).toBeUndefined();
  });

  it("질문 없이 시작한 세션은 질문 문장이 빈 문자열이고 요약에서는 null 이다", () => {
    const bare = newSession("s4", "owner:x", "2026-12-01T16:30:00.000Z");
    const r = sessionRecordOf(bare, { endedAt: "x", hasReport: false });
    expect(r.question).toBe("");
    expect(summarize(r).question).toBeNull();
  });

  it("원문은 세션의 메시지 그대로다", () => {
    expect(transcriptOf(session)).toEqual({ schemaVersion: 1, sessionId: "s1", messages: session.messages });
  });

  it("리포트의 날짜는 시작한 날의 서울 날짜이고 질문은 첫 면접관 메시지다", () => {
    // 16:30Z 는 서울의 다음 날 01:30 이다
    const stored = storedReportOf(session, { summary: "a", strengths: "b", weaknesses: "c", next: "d" });
    expect(stored).toEqual({
      schemaVersion: 1,
      sessionId: "s1",
      date: "2026-12-02",
      question: "질문입니다",
      summary: "a",
      strengths: "b",
      weaknesses: "c",
      next: "d",
    });
  });

  it("지우면 원문과 리포트가 없다고 적히고 나머지는 그대로다", () => {
    const before = record();
    expect(markDeleted(before, "2026-12-03T00:00:00.000Z")).toEqual({
      ...before,
      hasTranscript: false,
      hasReport: false,
      deletedAt: "2026-12-03T00:00:00.000Z",
    });
  });

  it("화면으로 가는 요약에는 주체의 주소가 없고, 질문과 주제는 스냅샷이다", () => {
    // 질문 id 가 지금 목록에 없어도 기록에 담긴 문장과 주제를 쓴다
    const summary = summarize(record({ questionId: "removed-question" }));
    expect(JSON.stringify(summary)).not.toContain("owner:x");
    expect(summary).toEqual({
      sessionId: "s1",
      questionId: "removed-question",
      question: "기록할 때의 질문 문장",
      topic: "java",
      startedAt: "2026-12-02T01:00:00.000Z",
      endedAt: "2026-12-02T01:20:00.000Z",
      turnCount: 3,
      hasTranscript: true,
      hasReport: true,
      deletedAt: null,
    });
  });

  it("아는 판의 온전한 기록만 읽을 수 있는 기록으로 본다", () => {
    expect(isKnownRecord(record())).toBe(true);
    expect(isKnownRecord({ ...record(), schemaVersion: 2 })).toBe(false);
    expect(isKnownRecord({ ...record(), schemaVersion: "1" })).toBe(false);
    expect(isKnownRecord({ ...record(), hasTranscript: "yes" })).toBe(false);
    const { question: _question, ...withoutQuestion } = record();
    void _question;
    expect(isKnownRecord(withoutQuestion)).toBe(false);
    // 키 사본을 들고 있던 이전 모양
    expect(isKnownRecord({ ...withoutQuestion, transcriptKey: "t", reportKey: null })).toBe(false);
    expect(isKnownRecord(null)).toBe(false);
    expect(isKnownRecord("기록")).toBe(false);
  });

  it("같은 판에 선택 필드가 더 있어도 읽는다 (판을 올리지 않고 필드를 더하는 길)", () => {
    expect(isKnownRecord({ ...record(), candidates: [{ id: "c1" }], somethingNew: 1 })).toBe(true);
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["소수", 1.5],
    ["음수", -1],
    ["문자열", "3"],
  ])("턴 수가 %s 인 기록은 읽지 않는다", (_name, turnCount) => {
    expect(isKnownRecord({ ...record(), turnCount })).toBe(false);
  });

  it.each(["startedAt", "endedAt", "deletedAt"] as const)("%s 가 시각으로 읽히지 않으면 읽지 않는다", (field) => {
    expect(isKnownRecord({ ...record(), [field]: "어제쯤" })).toBe(false);
    expect(isKnownRecord({ ...record(), [field]: "" })).toBe(false);
    expect(isKnownRecord({ ...record(), [field]: 1764637200000 })).toBe(false);
  });

  it.each([
    "2026",
    "2026-12-02",
    "December 2, 2026",
    "2026-12-02T01:00:00Z",
    "2026-12-02T01:00:00.000+09:00",
    "2026-12-02 01:00:00.000Z",
    "2026-12-02T01:00:00.000Z ",
  ])("시각이 toISOString 꼴(UTC, 밀리초, Z)이 아닌 %j 이면 읽지 않는다", (value) => {
    for (const field of ["startedAt", "endedAt", "deletedAt"]) {
      expect(isKnownRecord({ ...record(), [field]: value }), field).toBe(false);
    }
  });

  it("이 코드가 모르는 주제여도 문자열이면 읽고, 화면과 통계에는 기타로 보인다", () => {
    const raw = { ...record(), topic: "cooking" };
    expect(isKnownRecord(raw)).toBe(true);
    expect(isKnownRecord({ ...record(), topic: 3 })).toBe(false);
    expect(isKnownRecord({ ...record(), topic: null })).toBe(false);
    expect(summarize(raw as SessionRecord).topic).toBe("unknown");
    expect(topicCounts([raw as SessionRecord, record()])).toEqual([
      { topic: "java", count: 1 },
      { topic: "unknown", count: 1 },
    ]);
  });

  it("지우지 않은 기록의 deletedAt 은 null 이어야 한다", () => {
    expect(isKnownRecord({ ...record(), deletedAt: null })).toBe(true);
    expect(isKnownRecord({ ...record(), deletedAt: undefined })).toBe(false);
  });

  it("기록의 주인은 주체와 세션 id 가 모두 같아야 한다", () => {
    expect(belongsTo(record(), { keyId: "owner:x", sessionId: "s1" })).toBe(true);
    expect(belongsTo(record(), { keyId: "owner:y", sessionId: "s1" })).toBe(false);
    expect(belongsTo(record(), { keyId: "owner:x", sessionId: "s2" })).toBe(false);
  });

  it("최근에 시작한 기록이 앞에 온다", () => {
    const a = record({ sessionId: "a", startedAt: "2026-11-01T00:00:00.000Z" });
    const b = record({ sessionId: "b", startedAt: "2026-12-01T00:00:00.000Z" });
    expect(newestFirst([a, b]).map((r) => r.sessionId)).toEqual(["b", "a"]);
  });
});

describe("HistoryStats", () => {
  it("주의 시작은 서울 달력의 월요일이다", () => {
    // 2026-12-02 는 수요일
    expect(weekStartOf(new Date("2026-12-02T03:00:00.000Z"))).toBe("2026-11-30");
    // 일요일 15:00Z 는 서울의 월요일 00:00 이라 새 주다
    expect(weekStartOf(new Date("2026-12-06T14:59:59.000Z"))).toBe("2026-11-30");
    expect(weekStartOf(new Date("2026-12-06T15:00:00.000Z"))).toBe("2026-12-07");
    // 해를 넘는 주
    expect(weekStartOf(new Date("2027-01-01T03:00:00.000Z"))).toBe("2026-12-28");
  });

  it("최근 주를 끝으로 빈 주를 0 으로 채운다", () => {
    const now = new Date("2026-12-02T03:00:00.000Z");
    const weekly = weeklyCounts(
      [
        record({ startedAt: "2026-12-01T03:00:00.000Z" }),
        record({ startedAt: "2026-11-30T03:00:00.000Z" }),
        record({ startedAt: "2026-11-17T03:00:00.000Z" }),
        // 범위 밖의 오래된 기록은 주별 표에 없다
        record({ startedAt: "2026-01-05T03:00:00.000Z" }),
      ],
      now,
      3,
    );
    expect(weekly).toEqual([
      { weekStart: "2026-11-16", count: 1 },
      { weekStart: "2026-11-23", count: 0 },
      { weekStart: "2026-11-30", count: 2 },
    ]);
  });

  it("주제는 많은 순서로 세고, 지운 세션도 센다", () => {
    const records = [
      record({ topic: "java" }),
      record({ topic: "java", deletedAt: "2026-12-03T00:00:00.000Z", hasTranscript: false, hasReport: false }),
      record({ topic: "spring" }),
      record({ topic: "unknown" }),
    ];
    expect(topicCounts(records)).toEqual([
      { topic: "java", count: 2 },
      { topic: "spring", count: 1 },
      { topic: "unknown", count: 1 },
    ]);
    expect(historyStats(records, new Date("2026-12-02T03:00:00.000Z")).total).toBe(4);
  });

  it("기록이 없으면 합계 0, 주별은 0 으로 채운 12주, 주제는 빈 목록이다", () => {
    const stats = historyStats([], new Date("2026-12-02T03:00:00.000Z"));
    expect(stats.total).toBe(0);
    expect(stats.weekly).toHaveLength(12);
    expect(stats.weekly.every((w) => w.count === 0)).toBe(true);
    expect(stats.topics).toEqual([]);
  });
});

describe("groupByDrillDay", () => {
  const stuck = (over: Partial<StuckRecord>): StuckRecord => ({
    schemaVersion: 1,
    id: "id",
    keyId: "owner:x",
    date: "2026-09-23",
    postSlug: "a",
    turn: 2,
    question: "q",
    answer: "a",
    selfReport: "stuck",
    modelVerdict: "insufficient",
    modelReason: "r",
    createdAt: "2026-09-23T00:00:00Z",
    ...over,
  });

  it("날짜별로 묶고 최근 날짜를 앞에, 턴은 순서대로 둔다", () => {
    const grouped = groupByDrillDay([
      stuck({ date: "2026-09-23", turn: 3, answer: "셋" }),
      stuck({ date: "2026-09-24", turn: 2, postSlug: "b", answer: "다음 날" }),
      stuck({ date: "2026-09-23", turn: 2, answer: "둘" }),
    ]);
    expect(grouped.map((g) => [g.date, g.postSlug, g.turns.map((t) => t.answer)])).toEqual([
      ["2026-09-24", "b", ["다음 날"]],
      ["2026-09-23", "a", ["둘", "셋"]],
    ]);
  });

  it("주체와 내부 id 는 싣지 않는다", () => {
    const [group] = groupByDrillDay([stuck({})]);
    expect(JSON.stringify(group)).not.toContain("owner:x");
    expect(group.turns[0]).toEqual({
      turn: 2,
      question: "q",
      answer: "a",
      selfReport: "stuck",
      modelVerdict: "insufficient",
      modelReason: "r",
    });
  });
});

describe("isIsoTime", () => {
  it("toISOString 꼴의 있는 시각은 받는다", () => {
    expect(isIsoTime("2026-12-02T01:00:00.000Z")).toBe(true);
    expect(isIsoTime("2028-02-29T23:59:59.999Z")).toBe(true);
  });

  it.each(["2026-02-31T00:00:00.000Z", "2026-02-29T00:00:00.000Z", "2026-04-31T00:00:00.000Z", "2026-12-02T24:00:00.000Z"])(
    "꼴은 맞아도 달력에 없는 시각 %j 은 받지 않는다",
    (value) => {
      expect(isIsoTime(value)).toBe(false);
    },
  );
});

describe("isKnownReport", () => {
  const stored = {
    schemaVersion: 1,
    sessionId: "s1",
    date: "2026-12-02",
    question: "질문",
    summary: "a",
    strengths: "b",
    weaknesses: "c",
    next: "d",
  };

  it("내보내는 필드를 모두 확인한다. sessionId 가 글자가 아니면 읽지 못한다", () => {
    expect(isKnownReport(stored)).toBe(true);
    const { sessionId: _drop, ...noId } = stored;
    void _drop;
    expect(isKnownReport(noId)).toBe(false);
    expect(isKnownReport({ ...stored, sessionId: 7 })).toBe(false);
  });
});

describe("recordDamage", () => {
  it("읽을 줄 아는 기록은 손상이 아니다", () => {
    expect(recordDamage(record())).toBe("none");
  });

  it.each([
    ["null", null],
    ["숫자", 42],
    ["글자", "기록"],
    ["불리언", true],
    ["배열", [record()]],
  ])("JSON 으로 풀리지만 객체가 아닌 값(%s)은 손상이다", (_case, value) => {
    expect(recordDamage(value)).toBe("damaged");
  });

  it("읽을 줄 아는 판인데 모양이 틀린 객체는 손상이다", () => {
    expect(recordDamage({ ...record(), turnCount: "3" })).toBe("damaged");
    expect(recordDamage({ schemaVersion: 1 })).toBe("damaged");
  });

  it("판이 없거나 모르는 판인 객체는 손상으로 보지 않는다(새 코드가 쓴 기록일 수 있다)", () => {
    expect(recordDamage({ ...record(), schemaVersion: 2 })).toBe("unknown-version");
    const { schemaVersion: _v, ...noVersion } = record();
    void _v;
    expect(recordDamage(noVersion)).toBe("unknown-version");
  });
});
