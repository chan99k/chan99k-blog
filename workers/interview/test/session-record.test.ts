import { describe, it, expect } from "vitest";
import { historyStats, topicCounts, weekStartOf, weeklyCounts } from "../src/domain/interview/HistoryStats";
import { groupLegacy } from "../src/domain/interview/LegacyRecord";
import { newSession, withAssistantMessage, withUserMessage } from "../src/domain/interview/Session";
import {
  markDeleted,
  newestFirst,
  sessionRecordOf,
  storedReportOf,
  summarize,
  topicOf,
  transcriptOf,
  type SessionRecord,
} from "../src/domain/interview/SessionRecord";
import type { StuckRecord } from "../src/domain/drill/StuckRecord";

const record = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  schemaVersion: 1,
  sessionId: "s1",
  keyId: "owner:x",
  questionId: "java-gc-pause",
  startedAt: "2026-12-02T01:00:00.000Z",
  endedAt: "2026-12-02T01:20:00.000Z",
  turnCount: 3,
  transcriptKey: "transcript:owner:x:s1",
  reportKey: "report:owner:x:s1",
  candidateKeys: [],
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

  it("세션에서 질문 id, 시작 시각, 턴 수를 옮기고 받은 키를 그대로 적는다", () => {
    const r = sessionRecordOf(session, {
      endedAt: "2026-12-01T16:32:00.000Z",
      transcriptKey: "t-key",
      reportKey: null,
    });
    expect(r).toEqual({
      schemaVersion: 1,
      sessionId: "s1",
      keyId: "owner:x",
      questionId: "java-gc-pause",
      startedAt: "2026-12-01T16:30:00.000Z",
      endedAt: "2026-12-01T16:32:00.000Z",
      turnCount: 1,
      transcriptKey: "t-key",
      reportKey: null,
      candidateKeys: [],
      deletedAt: null,
    });
  });

  it("질문 id 가 없는 세션(이 필드 전에 저장된 것)은 questionId 가 null 이다", () => {
    const old = newSession("s2", "owner:x", "2026-12-01T16:30:00.000Z", "질문");
    expect(old.questionId).toBeUndefined();
    expect(sessionRecordOf(old, { endedAt: "x", transcriptKey: "t", reportKey: null }).questionId).toBeNull();
  });

  it("질문 문장 없이 id 만 넘기면 세션에 id 를 남기지 않는다", () => {
    expect(newSession("s3", "owner:x", "2026-12-01T16:30:00.000Z", undefined, "java-gc-pause").questionId).toBeUndefined();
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
      candidateKeys: [],
    });
  });

  it("지우면 원문과 리포트의 자리가 비고 나머지는 그대로다", () => {
    const before = record({ candidateKeys: ["candidate:1"] });
    expect(markDeleted(before, "2026-12-03T00:00:00.000Z")).toEqual({
      ...before,
      transcriptKey: null,
      reportKey: null,
      deletedAt: "2026-12-03T00:00:00.000Z",
    });
  });

  it("화면으로 가는 요약에는 저장소의 키가 없다", () => {
    const summary = summarize(record({ candidateKeys: ["candidate:1"] }));
    expect(JSON.stringify(summary)).not.toContain("owner:x");
    expect(summary).toMatchObject({ hasTranscript: true, hasReport: true, candidateCount: 1, topic: "java" });
    expect(summary.question).toContain("Full GC");
  });

  it("목록에 없는 질문 id 와 null 은 주제가 unknown 이다", () => {
    expect(topicOf({ questionId: "removed-question" })).toBe("unknown");
    expect(topicOf({ questionId: null })).toBe("unknown");
    expect(summarize(record({ questionId: "removed-question" })).question).toBeNull();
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
      record({ questionId: "java-gc-pause" }),
      record({ questionId: "java-equals-contract", deletedAt: "2026-12-03T00:00:00.000Z", transcriptKey: null, reportKey: null }),
      record({ questionId: "tx-requires-new" }),
      record({ questionId: null }),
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

describe("groupLegacy", () => {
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
    const grouped = groupLegacy([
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
    const [group] = groupLegacy([stuck({})]);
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
