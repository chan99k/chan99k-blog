import { describe, it, expect } from "vitest";
import { AppError } from "../../src/errors";
import { cronFailedLine } from "../../src/interfaces/http/routes/drill";
import { unhandledLine } from "../../src/interfaces/http/error-log";
import {
  candidatesRetryFailedLine,
  classifierUnreadableLine,
  classifiedLine,
  incompleteDeleteLine,
  listSkippedLine,
  reviewSkippedLine,
  recordFailureLine,
  unavailableSectionsLine,
  unreadableSectionsLine,
  UNREADABLE_RECORD_LINE,
} from "../../src/interfaces/http/record-log";

/**
 * 로그 줄의 계약(C9K-450, 소유자 결정 2026-12-03).
 * - 처리되지 않은 오류([unhandled]), cron([drill]), 분류기([review] classifier ...) 줄에는 세션 id 를 싣지 않는다
 * - 기록 진단 줄(list skipped, unreadable, unavailable, delete incomplete, classified)에는 무작위 UUID 세션 id 를 허용한다
 * - 키, 이메일, 오류 문구는 어떤 줄에도 싣지 않는다
 */
const SID = "11111111-1111-4111-8111-111111111111";
const EMAIL = "me@example.com";
const UUID_SHAPE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const poison = `KV GET failed: session:owner:${EMAIL}:${SID}`;

const noSessionId: [string, string][] = [
  ["unhandled", unhandledLine(new Error(poison), { method: "GET", route: "/api/admin/interview/history/:sessionId", stage: "handler" })],
  ["unhandled(AppError)", unhandledLine(new AppError(poison, 500, "x"), { method: SID, route: `/x/${SID}`, stage: SID })],
  ["cron", cronFailedLine(new Error(poison))],
  ["cron(AppError)", cronFailedLine(new AppError("CORPUS_READ_ERROR", 500, poison))],
  ["classifier", classifierUnreadableLine("noArray")],
  ["classifier(bad)", classifierUnreadableLine(`${SID} ${EMAIL}`)],
  ["record unreadable", UNREADABLE_RECORD_LINE],
  ["candidates retry", candidatesRetryFailedLine(new Error(poison))],
];

describe("세션 id 를 싣지 않는 줄", () => {
  it.each(noSessionId)("%s 줄에는 UUID 모양이 없다", (_name, line) => {
    expect(line).not.toMatch(UUID_SHAPE);
  });
});

describe("어떤 줄에도 이메일과 오류 문구를 싣지 않는다", () => {
  const diagnostics: [string, string][] = [
    ["unreadable", unreadableSectionsLine(SID, [`x${EMAIL}`])!],
    ["unavailable", unavailableSectionsLine(SID, [poison])!],
    ["delete incomplete", incompleteDeleteLine(`owner:${EMAIL}`, [poison])],
    ["record failed", recordFailureLine({ stage: poison, cause: new Error(poison) })],
    ["list skipped", listSkippedLine([{ sessionId: `session:owner:${EMAIL}:${SID}`, reason: poison }])!],
    ["review list skipped", reviewSkippedLine([{ sessionId: `owner:${EMAIL}`, reason: poison }])!],
    [
      "classified",
      classifiedLine(`owner:${EMAIL}`, { candidates: [], dropped: 0, truncated: false, calledModel: true }),
    ],
  ];
  it.each([...noSessionId, ...diagnostics])("%s", (_name, line) => {
    expect(line).not.toContain("@");
    expect(line).not.toContain("session:owner");
    expect(line).not.toContain("KV GET failed");
    expect(line).not.toContain("\n");
  });

  it("기록 진단 줄은 UUID 세션 id 를 허용한다", () => {
    expect(unreadableSectionsLine(SID, ["report"])).toContain(SID);
    expect(incompleteDeleteLine(SID, ["record"])).toContain(SID);
  });
});
