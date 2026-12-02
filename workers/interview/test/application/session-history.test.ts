import { describe, it, expect } from "vitest";
import { answerInterviewTurn } from "../../src/application/usecases/AnswerInterviewTurn";
import { deleteSessionHistory } from "../../src/application/usecases/DeleteSessionHistory";
import { listHistory } from "../../src/application/usecases/ListHistory";
import { readSessionHistory } from "../../src/application/usecases/ReadSessionHistory";
import { recordSession } from "../../src/application/usecases/RecordSession";
import { startSession } from "../../src/application/usecases/StartSession";
import type {
  BudgetLedger,
  CorpusReader,
  InterviewerModel,
  SessionRecordStore,
  SessionStore,
} from "../../src/application/ports";
import type { Session } from "../../src/domain/interview/Session";
import { AppError } from "../../src/errors";
import { memorySessionRecordStore } from "../../src/infrastructure/memory/MemorySessionRecordStore";

const ME = "owner:me@example.com";
const OTHER = "owner:other@example.com";
const NOW = new Date("2026-12-02T03:00:00.000Z");
const REPORT =
  "<report><summary>총평</summary><strengths>강점</strengths><weaknesses>약점</weaknesses><next>다음</next></report>";

function memorySessions(): SessionStore & { ids(): string[] } {
  const store = new Map<string, Session>();
  return {
    ids: () => [...store.keys()].sort(),
    find: async (id) => store.get(id) ?? null,
    save: async (s) => void store.set(s.sessionId, s),
    remove: async (id) => void store.delete(id),
  };
}

const budget: BudgetLedger = { spent: async () => 0, accrue: async () => undefined };
const corpus: CorpusReader = {
  persona: async () => "너는 면접관이다",
  publishedPosts: async () => [],
  publishedSlugs: async () => [],
  post: async () => null,
};
const scripted = (reply: string): InterviewerModel => ({
  stream: async () =>
    (async function* () {
      yield reply;
    })(),
});

function world() {
  const sessions = memorySessions();
  const records = memorySessionRecordStore();
  return { sessions, records, budget, corpus };
}

/** 세션을 열고 한 턴 답한다. reply 에 리포트 꼬리가 있으면 그 턴으로 면접이 끝난다 */
async function playTurn(
  w: ReturnType<typeof world>,
  input: { key: string; sessionId: string; reply: string; start?: boolean; questionId?: string },
) {
  if (input.start !== false) {
    await startSession(w, { key: input.key, now: NOW, sessionId: input.sessionId, questionId: input.questionId ?? "java-gc-pause" });
  }
  const turn = await answerInterviewTurn(
    { ...w, model: scripted(input.reply) },
    { key: input.key, sessionId: input.sessionId, content: "내 답변", now: NOW },
  );
  let full = "";
  for await (const chunk of turn.stream) full += chunk;
  return turn.onComplete(full);
}

describe("면접을 끝내면 세션 기록이 생긴다", () => {
  it("끝나지 않은 턴은 아무것도 기록하지 않는다", async () => {
    const w = world();
    const finish = await playTurn(w, { key: ME, sessionId: "s1", reply: "꼬리질문입니다" });
    expect(finish).toEqual({ ended: false, report: null, recorded: false });
    expect(w.records.keys()).toEqual([]);
  });

  it("리포트로 끝난 턴은 기록, 원문, 리포트를 남긴다", async () => {
    const w = world();
    const finish = await playTurn(w, { key: ME, sessionId: "s1", reply: `수고하셨습니다 ${REPORT}` });
    expect(finish.ended).toBe(true);
    expect(finish.recorded).toBe(true);
    // finish 프레임으로 나가는 값에 세션이 섞이지 않는다
    expect(Object.keys(finish).sort()).toEqual(["ended", "recorded", "report"]);

    expect(w.records.keys()).toEqual([`report:${ME}:s1`, `session:${ME}:s1`, `transcript:${ME}:s1`]);

    const record = await w.records.findRecord(ME, "s1");
    expect(record).toMatchObject({
      sessionId: "s1",
      keyId: ME,
      questionId: "java-gc-pause",
      startedAt: NOW.toISOString(),
      turnCount: 1,
      transcriptKey: `transcript:${ME}:s1`,
      reportKey: `report:${ME}:s1`,
      candidateKeys: [],
      deletedAt: null,
    });

    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.messages?.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
    expect(detail.messages?.[0].content).toContain("Full GC");
    expect(detail.messages?.[1].content).toBe("내 답변");
    // 원문에는 리포트 꼬리가 없다
    expect(detail.messages?.[2].content).toBe("수고하셨습니다");
    expect(detail.report).toMatchObject({ summary: "총평", strengths: "강점", weaknesses: "약점", next: "다음", date: "2026-12-02" });
    expect(detail.report?.question).toContain("Full GC");
    expect(detail.candidates).toEqual([]);
    expect(JSON.stringify(detail)).not.toContain(ME);
  });

  it("리포트 없이 끝난 면접(마지막 턴)도 대화는 기록한다", async () => {
    const w = world();
    await startSession(w, { key: ME, now: NOW, sessionId: "s1", questionId: "java-gc-pause" });
    const turn = await answerInterviewTurn(
      { ...w, model: scripted("리포트를 빠뜨린 마무리") },
      { key: ME, sessionId: "s1", content: "내 답변", now: NOW, turnsRemaining: 0 },
    );
    const finish = await turn.onComplete("리포트를 빠뜨린 마무리");
    expect(finish).toEqual({ ended: true, report: null, recorded: true });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`, `transcript:${ME}:s1`]);
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.session.hasReport).toBe(false);
    expect(detail.report).toBeNull();
    expect(detail.messages).toHaveLength(3);
  });

  it("기록 저장이 실패해도 턴은 끝나고 recorded 가 false 다", async () => {
    const w = world();
    const failing: SessionRecordStore = {
      ...w.records,
      saveTranscript: async () => {
        throw new Error("KV down");
      },
    };
    await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    const turn = await answerInterviewTurn(
      { ...w, records: failing, model: scripted(`끝 ${REPORT}`) },
      { key: ME, sessionId: "s1", content: "내 답변", now: NOW },
    );
    const finish = await turn.onComplete(`끝 ${REPORT}`);
    expect(finish.ended).toBe(true);
    expect(finish.report).not.toBeNull();
    expect(finish.recorded).toBe(false);
  });
});

describe("기록 목록과 통계", () => {
  it("자기 기록만, 최근 것부터 돌려주고 통계를 같이 낸다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}`, questionId: "java-gc-pause" });
    await playTurn(w, { key: OTHER, sessionId: "s2", reply: `끝 ${REPORT}`, questionId: "tx-requires-new" });

    const mine = await listHistory(w, { keyId: ME, now: NOW });
    expect(mine.sessions.map((s) => s.sessionId)).toEqual(["s1"]);
    expect(mine.stats.total).toBe(1);
    expect(mine.stats.topics).toEqual([{ topic: "java", count: 1 }]);
    expect(mine.stats.weekly.at(-1)).toEqual({ weekStart: "2026-11-30", count: 1 });
  });

  it("주체 이름이 접두사로 겹쳐도 남의 기록이 섞이지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: "owner:a", sessionId: "s1", reply: `끝 ${REPORT}` });
    await playTurn(w, { key: "owner:ab", sessionId: "s2", reply: `끝 ${REPORT}` });
    expect((await listHistory(w, { keyId: "owner:a", now: NOW })).sessions.map((s) => s.sessionId)).toEqual(["s1"]);
  });
});

describe("다시 읽기", () => {
  it("없는 세션은 RECORD_NOT_FOUND 다", async () => {
    await expect(readSessionHistory(world(), { keyId: ME, sessionId: "nope" })).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
      status: 404,
    });
  });

  it("남의 세션 id 로는 읽지 못한다", async () => {
    const w = world();
    await playTurn(w, { key: OTHER, sessionId: "theirs", reply: `끝 ${REPORT}` });
    await expect(readSessionHistory(w, { keyId: ME, sessionId: "theirs" })).rejects.toBeInstanceOf(AppError);
  });
});

describe("지우기", () => {
  it("그 세션의 원문과 리포트만 사라지고 다른 세션의 기록은 그대로다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `첫 면접 끝 ${REPORT}` });
    await playTurn(w, { key: ME, sessionId: "s2", reply: `둘째 면접 끝 ${REPORT}` });
    await playTurn(w, { key: OTHER, sessionId: "s1", reply: `남의 면접 끝 ${REPORT}` });
    const before = await readSessionHistory(w, { keyId: ME, sessionId: "s2" });
    const theirs = await readSessionHistory(w, { keyId: OTHER, sessionId: "s1" });

    const at = new Date("2026-12-03T00:00:00.000Z");
    const summary = await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: at });

    expect(summary).toMatchObject({ sessionId: "s1", hasTranscript: false, hasReport: false, deletedAt: at.toISOString() });
    // 남은 키: 지운 세션은 기록만, 나머지는 셋 다
    expect(w.records.keys()).toEqual(
      [
        `report:${ME}:s2`,
        `report:${OTHER}:s1`,
        `session:${ME}:s1`,
        `session:${ME}:s2`,
        `session:${OTHER}:s1`,
        `transcript:${ME}:s2`,
        `transcript:${OTHER}:s1`,
      ].sort(),
    );
    expect(await readSessionHistory(w, { keyId: ME, sessionId: "s2" })).toEqual(before);
    expect(await readSessionHistory(w, { keyId: OTHER, sessionId: "s1" })).toEqual(theirs);

    const gone = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(gone.messages).toBeNull();
    expect(gone.report).toBeNull();
    expect(gone.session.deletedAt).toBe(at.toISOString());
  });

  it("아직 만료되지 않은 진행 세션의 사본도 지운다. 다른 세션의 사본은 남는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await playTurn(w, { key: ME, sessionId: "s2", reply: `끝 ${REPORT}` });
    expect(w.sessions.ids()).toEqual(["s1", "s2"]);
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    expect(w.sessions.ids()).toEqual(["s2"]);
  });

  it("지운 세션도 목록과 통계에 남는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0].deletedAt).not.toBeNull();
    expect(list.stats.total).toBe(1);
  });

  it("두 번 지워도 성공하고 처음 지운 시각이 유지된다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const first = await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: new Date("2026-12-03T00:00:00.000Z") });
    const second = await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: new Date("2026-12-04T00:00:00.000Z") });
    expect(second).toEqual(first);
  });

  it("남의 세션 id 로는 지우지 못하고 아무것도 바뀌지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: OTHER, sessionId: "theirs", reply: `끝 ${REPORT}` });
    const keys = w.records.keys();
    await expect(deleteSessionHistory(w, { keyId: ME, sessionId: "theirs", now: NOW })).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
    });
    expect(w.records.keys()).toEqual(keys);
    expect(w.sessions.ids()).toEqual(["theirs"]);
  });

  it("원문을 지우다 실패하면 기록에 키가 남아 다시 지울 수 있다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    let fail = true;
    const flaky: SessionRecordStore = {
      ...w.records,
      remove: async (key) => {
        if (fail && key.startsWith("report:")) throw new Error("KV down");
        await w.records.remove(key);
      },
    };
    await expect(deleteSessionHistory({ ...w, records: flaky }, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toThrow("KV down");
    expect((await w.records.findRecord(ME, "s1"))?.deletedAt).toBeNull();

    fail = false;
    await deleteSessionHistory({ ...w, records: flaky }, { keyId: ME, sessionId: "s1", now: NOW });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });

  it("세션 기록이나 다른 종류의 키는 remove 로 지울 수 없다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await expect(w.records.remove(`session:${ME}:s1`)).rejects.toThrow();
    await expect(w.records.remove(`stuck:${ME}:2026-09-23:02`)).rejects.toThrow();
    expect(w.records.keys()).toHaveLength(3);
  });
});

describe("recordSession", () => {
  it("같은 세션을 다시 기록하면 같은 키에 덮어쓴다", async () => {
    const w = world();
    const { session } = await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    await recordSession(w, { session, report: null, now: NOW });
    await recordSession(w, { session, report: null, now: NOW });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`, `transcript:${ME}:s1`]);
  });
});
