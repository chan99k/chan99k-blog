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
  KeyStore,
  SessionRecordStore,
  SessionStore,
} from "../../src/application/ports";
import type { KeyRecord } from "../../src/domain/access/KeyRecord";
import type { Session } from "../../src/domain/interview/Session";
import type { SessionRecord } from "../../src/domain/interview/SessionRecord";
import { AppError } from "../../src/errors";
import { memoryCandidateStore } from "../../src/infrastructure/memory/MemoryCandidateStore";
import { memorySessionRecordStore } from "../../src/infrastructure/memory/MemorySessionRecordStore";

const ME = "owner:me@example.com";
const OTHER = "owner:other@example.com";
const REVIEWER = "invite:acme";
const NOW = new Date("2026-12-02T03:00:00.000Z");

// 역할의 원본은 KEYS 의 레코드다. 이름이 owner: 로 시작해도 레코드가 없으면 owner 가 아니다
const KEY_RECORDS: KeyRecord[] = [
  ...[ME, OTHER, "owner:a", "owner:ab"].map((key): KeyRecord => ({ role: "owner", key, tier: "sonnet" })),
  {
    role: "reviewer",
    key: REVIEWER,
    tier: "sonnet",
    company: "acme",
    totalLimit: 15,
    expiresAt: "2999-01-01T00:00:00.000Z",
    issuedAt: "2026-12-01T00:00:00.000Z",
  },
];
const keys: KeyStore = {
  find: async (key) => KEY_RECORDS.find((r) => r.key === key) ?? null,
  save: async () => undefined,
};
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

/** 저장된 기록 본문. 없거나 JSON 이 아니면 null 이다 */
async function recordOf(
  records: SessionRecordStore,
  keyId: string,
  sessionId: string,
): Promise<SessionRecord | null> {
  const stored = await records.findRecord(keyId, sessionId);
  return stored.kind === "value" ? (stored.value as SessionRecord) : null;
}

function world() {
  const sessions = memorySessions();
  const records = memorySessionRecordStore();
  const candidates = memoryCandidateStore();
  return { sessions, records, candidates, budget, corpus, keys };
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

    const record = await recordOf(w.records, ME, "s1");
    expect(record).toMatchObject({
      sessionId: "s1",
      keyId: ME,
      questionId: "java-gc-pause",
      startedAt: NOW.toISOString(),
      turnCount: 1,
      topic: "java",
      hasTranscript: true,
      hasReport: true,
      deletedAt: null,
    });
    // 질문 문장을 기록에 스냅샷으로 담는다. 저장소의 키는 기록에 적지 않는다
    expect(record?.question).toContain("Full GC");
    expect(JSON.stringify(record)).not.toContain("transcript:");

    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.messages?.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
    expect(detail.messages?.[0].content).toContain("Full GC");
    expect(detail.messages?.[1].content).toBe("내 답변");
    // 원문에는 리포트 꼬리가 없다
    expect(detail.messages?.[2].content).toBe("수고하셨습니다");
    expect(detail.report).toMatchObject({ summary: "총평", strengths: "강점", weaknesses: "약점", next: "다음", date: "2026-12-02" });
    expect(detail.report?.question).toContain("Full GC");
    // 아직 후보를 뽑지 않았다(조각 7b 의 분류는 소유자가 눌러야 돈다)
    expect(detail.candidates).toBeNull();
    expect(JSON.stringify(detail)).not.toContain(ME);
  });

  // 방문자의 글자를 만료 없는 저장소에 남기지 않는다(backend.md). HTTP 에서는 ownerOnly 가
  // 먼저 막지만, 이 유스케이스를 다른 경로가 다시 쓰더라도 열리지 않아야 한다
  it.each([
    ["마지막 턴으로 닫힌 reviewer", REVIEWER, "리포트를 빠뜨린 마무리", 0],
    ["리포트로 닫힌 reviewer", REVIEWER, `끝 ${REPORT}`, 3],
    ["KEYS 에 레코드가 없는 owner: 이름의 키", "owner:ghost@example.com", `끝 ${REPORT}`, null],
  ])("owner 가 아닌 키는 기록하지 않는다: %s", async (_name, key, reply, turnsRemaining) => {
    const w = world();
    await startSession(w, { key, now: NOW, sessionId: "s1", questionId: "java-gc-pause" });
    const turn = await answerInterviewTurn(
      { ...w, model: scripted(reply) },
      { key, sessionId: "s1", content: "방문자가 쓴 글자", now: NOW, turnsRemaining },
    );
    const finish = await turn.onComplete(reply);
    expect(finish.ended).toBe(true);
    expect(finish.recorded).toBe(false);
    expect(w.records.keys()).toEqual([]);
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

  it("기록 저장이 실패하면 원인을 onRecordFailure 로 넘긴다. 성공한 턴에서는 부르지 않는다", async () => {
    const w = world();
    const failing: SessionRecordStore = {
      ...w.records,
      saveRecord: async () => {
        throw new Error("KV down");
      },
    };
    const causes: unknown[] = [];
    const onRecordFailure = (failure: unknown) => void causes.push(failure);

    await startSession(w, { key: ME, now: NOW, sessionId: "ok" });
    const ok = await answerInterviewTurn(
      { ...w, model: scripted(`끝 ${REPORT}`) },
      { key: ME, sessionId: "ok", content: "내 답변", now: NOW, onRecordFailure },
    );
    await ok.onComplete(`끝 ${REPORT}`);
    expect(causes).toEqual([]);

    await startSession(w, { key: ME, now: NOW, sessionId: "bad" });
    const bad = await answerInterviewTurn(
      { ...w, records: failing, model: scripted(`끝 ${REPORT}`) },
      { key: ME, sessionId: "bad", content: "내 답변", now: NOW, onRecordFailure },
    );
    expect((await bad.onComplete(`끝 ${REPORT}`)).recorded).toBe(false);
    expect(causes).toHaveLength(1);
    expect(causes[0]).toMatchObject({ stage: "record" });
    expect(((causes[0] as { cause: Error }).cause).message).toBe("KV down");
    // 실패한 세션의 키는 남지 않는다
    expect(w.records.keys().filter((k) => k.endsWith(":bad"))).toEqual([]);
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
    const { session: summary, candidatesRetryError } = await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: at });

    expect(candidatesRetryError).toBeNull();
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

  it("리포트를 지우다 실패하면 기록이 지워지지 않은 채 남아 다시 지울 수 있다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    let fail = true;
    const flaky: SessionRecordStore = {
      ...w.records,
      removeReport: async (of) => {
        if (fail) throw new Error("KV down");
        await w.records.removeReport(of);
      },
    };
    await expect(deleteSessionHistory({ ...w, records: flaky }, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toThrow("KV down");
    expect((await recordOf(w.records, ME, "s1"))?.deletedAt).toBeNull();

    fail = false;
    await deleteSessionHistory({ ...w, records: flaky }, { keyId: ME, sessionId: "s1", now: NOW });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });

  it("기록이 없다고 적은 원문과 리포트도 함께 지운다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    // 기록과 저장소가 어긋난 경우: 기록은 리포트가 없다고 하지만 리포트가 남아 있다
    const record = await recordOf(w.records, ME, "s1");
    await w.records.saveRecord({ ...record!, hasReport: false, hasTranscript: false });
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });
});

describe("읽을 줄 모르는 판의 기록", () => {
  async function withFutureRecord() {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await playTurn(w, { key: ME, sessionId: "s2", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "s2");
    // 목록용 요약도 없는, 다음 판의 기록
    w.records.putRaw(`session:${ME}:s2`, JSON.stringify({ ...record, schemaVersion: 2, shape: "new" }));
    return w;
  }

  it("목록과 통계에서 빠진다", async () => {
    const w = await withFutureRecord();
    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions.map((s) => s.sessionId)).toEqual(["s1"]);
    expect(list.stats.total).toBe(1);
  });

  it("상세와 지우기에서는 없는 기록이고, 저장된 것은 그대로다", async () => {
    const w = await withFutureRecord();
    const before = w.records.keys();
    await expect(readSessionHistory(w, { keyId: ME, sessionId: "s2" })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    await expect(deleteSessionHistory(w, { keyId: ME, sessionId: "s2", now: NOW })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(w.records.keys()).toEqual(before);
  });
});

describe("질문 목록이 바뀐 뒤의 옛 기록", () => {
  it("기록할 때의 질문 문장과 주제를 그대로 보여 준다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    // 질문 id 가 목록에서 사라진 것과 같은 상황을 만든다
    const record = await recordOf(w.records, ME, "s1");
    await w.records.saveRecord({ ...record!, questionId: "removed-from-pool" });

    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions[0]).toMatchObject({ questionId: "removed-from-pool", topic: "java" });
    expect(list.sessions[0].question).toContain("Full GC");
    expect(list.stats.topics).toEqual([{ topic: "java", count: 1 }]);
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.session.question).toContain("Full GC");
    expect(detail.session.topic).toBe("java");
  });
});

describe("저장소가 요청과 다른 기록을 돌려줘도 남의 것을 읽거나 지우지 않는다", () => {
  // 기록 본문이 통째로 남의 것인 경우다. keyId, sessionId, 두 키가 서로는 맞아서
  // 기록 본문을 기준으로 대조하면 통과해 버린다. 기준은 요청(인증된 주체)이어야 한다
  async function crossed() {
    const w = world();
    await playTurn(w, { key: OTHER, sessionId: "s9", reply: `남의 면접 ${REPORT}` });
    const theirs = await w.records.findRecord(OTHER, "s9");
    const records: SessionRecordStore = {
      ...w.records,
      findRecord: async (keyId, sessionId) =>
        keyId === ME && sessionId === "s1" ? theirs : w.records.findRecord(keyId, sessionId),
    };
    return { w, deps: { ...w, records } };
  }

  it("읽기는 없는 기록으로 끝난다", async () => {
    const { deps } = await crossed();
    await expect(readSessionHistory(deps, { keyId: ME, sessionId: "s1" })).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
    });
  });

  it("지우기는 없는 기록으로 끝나고 남의 원문, 리포트, 진행 세션이 그대로다", async () => {
    const { w, deps } = await crossed();
    const before = w.records.keys();
    await expect(deleteSessionHistory(deps, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toMatchObject({
      code: "RECORD_NOT_FOUND",
    });
    expect(w.records.keys()).toEqual(before);
    expect(w.sessions.ids()).toEqual(["s9"]);
    expect((await readSessionHistory(w, { keyId: OTHER, sessionId: "s9" })).messages).toHaveLength(3);
  });
});

describe("이미 기록된 세션을 다시 기록하려 할 때", () => {
  it("두 번째 기록이 실패해도 첫 번째 기록의 원문과 리포트가 남는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const before = w.records.keys();
    const session = (await w.sessions.find("s1"))!;
    const broken: SessionRecordStore = {
      ...w.records,
      saveRecord: async () => {
        throw new Error("KV down");
      },
    };
    await recordSession(
      { ...w, records: broken },
      { session, report: { summary: "a", strengths: "b", weaknesses: "c", next: "d" }, now: NOW },
    ).catch(() => undefined);
    expect(w.records.keys()).toEqual(before);
    expect((await readSessionHistory(w, { keyId: ME, sessionId: "s1" })).messages).toHaveLength(3);
  });

  it("이미 있는 기록을 그대로 돌려주고 다시 쓰지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const first = await recordOf(w.records, ME, "s1");
    const session = (await w.sessions.find("s1"))!;
    const again = await recordSession(w, { session, report: null, now: new Date("2026-12-09T00:00:00.000Z") });
    expect(again).toEqual(first);
    expect((await readSessionHistory(w, { keyId: ME, sessionId: "s1" })).report).not.toBeNull();
  });
});

describe("이미 있는 기록이 멀쩡한 이 세션의 기록이 아닐 때", () => {
  async function setup() {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const session = (await w.sessions.find("s1"))!;
    const record = (await recordOf(w.records, ME, "s1"))!;
    return { w, session, record };
  }

  it("지워진 기록이면 기록됨으로 답하지 않고 다시 쓰지도 않는다", async () => {
    const { w, session } = await setup();
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    const before = w.records.keys();
    expect(await recordSession(w, { session, report: null, now: NOW })).toBeNull();
    expect(w.records.keys()).toEqual(before);
    expect((await recordOf(w.records, ME, "s1"))?.deletedAt).not.toBeNull();
  });

  it("본문이 남의 것이면 기록됨으로 답하지 않는다", async () => {
    const { w, session, record } = await setup();
    w.records.putRaw(`session:${ME}:s1`, JSON.stringify({ ...record, keyId: OTHER }));
    expect(await recordSession(w, { session, report: null, now: NOW })).toBeNull();
  });

  it("읽을 줄 모르는 판이면 기록됨으로 답하지 않고 덮어쓰지 않는다", async () => {
    const { w, session, record } = await setup();
    const raw = JSON.stringify({ ...record, schemaVersion: 2 });
    w.records.putRaw(`session:${ME}:s1`, raw);
    expect(await recordSession(w, { session, report: null, now: NOW })).toBeNull();
    expect(JSON.stringify(await recordOf(w.records, ME, "s1"))).toBe(raw);
  });
});

describe("기록 자리에 JSON 이 아닌 값이 있을 때", () => {
  async function corrupted() {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(`session:${ME}:s1`, "{깨진 값");
    return w;
  }

  it("recordSession 은 기록 없음으로 보지 않고 실패하며 그 자리를 덮어쓰지 않는다", async () => {
    const w = await corrupted();
    const session = (await w.sessions.find("s1"))!;
    const err = await recordSession(w, { session, report: null, now: NOW }).catch((e) => e);
    expect(err).toMatchObject({ stage: "existing" });
    expect(err.cause).toMatchObject({ name: "CorruptRecordError" });
    // 원문과 리포트도 지우지 않는다. 쓰기를 시작하기 전에 멈췄다
    expect(w.records.keys()).toEqual([`report:${ME}:s1`, `session:${ME}:s1`, `transcript:${ME}:s1`]);
  });

  it("목록에서는 빠져 치울 대상으로 알려지고, 상세는 실패하며, 지우기는 기록 키까지 치운다", async () => {
    const w = await corrupted();
    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions).toEqual([]);
    expect(list.unreadable).toEqual(["s1"]);
    // 상세는 없는 기록으로 숨기지 않는다
    await expect(readSessionHistory(w, { keyId: ME, sessionId: "s1" })).rejects.toMatchObject({ name: "CorruptRecordError" });
    expect(w.records.keys()).toHaveLength(3);
    // 지우기는 성공하고, 요약을 만들 수 없으니 null 을 돌려준다(아래 "기록 본문이 깨진 세션의 지우기")
    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).session).toBeNull();
    expect(w.records.keys()).toEqual([]);
  });
});

describe("recordSession 이 중간에 실패하면 아무 키도 남기지 않는다", () => {
  const REPORT_VALUE = { summary: "a", strengths: "b", weaknesses: "c", next: "d" };
  const STAGE_OF = { saveTranscript: "transcript", saveReport: "report", saveRecord: "record" } as const;

  it.each(["saveTranscript", "saveReport", "saveRecord"] as const)("%s 가 실패한 경우", async (failing) => {
    const w = world();
    const { session } = await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    const broken: SessionRecordStore = {
      ...w.records,
      [failing]: async () => {
        throw new Error("KV down");
      },
    };
    const err = await recordSession(
      { ...w, records: broken },
      { session, report: REPORT_VALUE, now: NOW },
    ).catch((e) => e);
    // 어느 단계였는지 알려 주고, 오류의 문구에는 원인의 글자를 옮기지 않는다
    expect(err).toMatchObject({ name: "RecordSessionError", stage: STAGE_OF[failing] });
    expect(err.message).not.toContain("KV down");
    expect(err.cause.message).toBe("KV down");
    expect(w.records.keys()).toEqual([]);
  });

  it("owner 확인이나 기존 기록 확인이 실패해도 단계를 알려 주고 아무것도 쓰지 않는다", async () => {
    const w = world();
    const { session } = await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    const down = async () => {
      throw new Error("KV down");
    };
    await expect(
      recordSession({ ...w, keys: { ...w.keys, find: down } }, { session, report: null, now: NOW }),
    ).rejects.toMatchObject({ stage: "owner" });
    await expect(
      recordSession({ ...w, records: { ...w.records, findRecord: down } }, { session, report: null, now: NOW }),
    ).rejects.toMatchObject({ stage: "existing" });
    expect(w.records.keys()).toEqual([]);
  });

  it("다른 세션의 기록은 그대로다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s0", reply: `끝 ${REPORT}` });
    const before = w.records.keys();
    const { session } = await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    const broken: SessionRecordStore = {
      ...w.records,
      saveRecord: async () => {
        throw new Error("KV down");
      },
    };
    await expect(
      recordSession({ ...w, records: broken }, { session, report: REPORT_VALUE, now: NOW }),
    ).rejects.toMatchObject({ stage: "record" });
    expect(w.records.keys()).toEqual(before);
  });

  it("되돌리는 삭제까지 실패해도 처음의 실패를 던진다", async () => {
    const w = world();
    const { session } = await startSession(w, { key: ME, now: NOW, sessionId: "s1" });
    const broken: SessionRecordStore = {
      ...w.records,
      saveRecord: async () => {
        throw new Error("KV down");
      },
      removeTranscript: async () => {
        throw new Error("remove down");
      },
      removeReport: async () => {
        throw new Error("remove down");
      },
    };
    const err = await recordSession({ ...w, records: broken }, { session, report: null, now: NOW }).catch((e) => e);
    expect(err).toMatchObject({ stage: "record" });
    expect(err.cause.message).toBe("KV down");
  });
});

describe("이 코드가 모르는 주제로 쓰인 기록 (분류가 늘어난 뒤의 롤백)", () => {
  async function withNewTopic() {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "s1");
    // 요약 없이 본문만: 목록이 본문을 읽는 길
    w.records.putRaw(`session:${ME}:s1`, JSON.stringify({ ...record, topic: "cooking" }));
    return w;
  }

  it("목록과 통계에서 기타로 보이고 사라지지 않는다", async () => {
    const w = await withNewTopic();
    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions.map((s) => [s.sessionId, s.topic])).toEqual([["s1", "unknown"]]);
    expect(list.stats.topics).toEqual([{ topic: "unknown", count: 1 }]);
  });

  it("상세가 열리고, 지워도 저장된 주제 값은 그대로다", async () => {
    const w = await withNewTopic();
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.session.topic).toBe("unknown");
    expect(detail.messages).toHaveLength(3);
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    const stored = (await recordOf(w.records, ME, "s1")) as unknown as { topic: string; deletedAt: string | null };
    expect(stored.topic).toBe("cooking");
    expect(stored.deletedAt).not.toBeNull();
    // 지운 뒤의 목록용 요약에도 저장값이 그대로 들어간다
    expect((await listHistory(w, { keyId: ME, now: NOW })).sessions[0]).toMatchObject({ topic: "unknown" });
  });
});

describe("원문이나 리포트만 읽을 수 없는 기록", () => {
  const cases: [string, string, string][] = [
    ["모르는 판의 리포트", "report", JSON.stringify({ schemaVersion: 9, sessionId: "s1", shape: "new" })],
    ["필드가 빠진 리포트", "report", JSON.stringify({ schemaVersion: 1, sessionId: "s1", summary: "a" })],
    ["JSON 이 아닌 리포트", "report", "{깨진 값"],
    ["messages 가 배열이 아닌 원문", "transcript", JSON.stringify({ schemaVersion: 1, sessionId: "s1", messages: "not-an-array" })],
    ["메시지 모양이 틀린 원문", "transcript", JSON.stringify({ schemaVersion: 1, sessionId: "s1", messages: [{ role: "system", content: 1 }] })],
    ["모르는 판의 원문", "transcript", JSON.stringify({ schemaVersion: 9, sessionId: "s1", messages: [] })],
    ["JSON 이 아닌 원문", "transcript", "{깨진 값"],
  ];

  it.each(cases)("%s: 그 구획만 없는 것으로 돌리고 무엇을 못 읽었는지 알려 준다", async (_name, kind, raw) => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(`${kind}:${ME}:s1`, raw);

    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.unreadable).toEqual([kind]);
    expect(detail.unavailable).toEqual([]);
    if (kind === "report") {
      expect(detail.report).toBeNull();
      expect(detail.messages).toHaveLength(3);
    } else {
      expect(detail.messages).toBeNull();
      expect(detail.report).not.toBeNull();
    }
    // 못 읽는 값이 응답에 섞여 나가지 않는다
    expect(JSON.stringify(detail)).not.toContain("not-an-array");
    expect(JSON.stringify(detail)).not.toContain("shape");
  });

  it("멀쩡한 기록에서는 못 읽은 구획이 없다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    expect(await readSessionHistory(w, { keyId: ME, sessionId: "s1" })).toMatchObject({ unreadable: [], unavailable: [] });
  });

  it("기록은 있다고 하는데 값이 없는 구획도 손상으로 본다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await w.records.removeReport({ keyId: ME, sessionId: "s1" });
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail).toMatchObject({ report: null, unreadable: ["report"], unavailable: [] });
  });

  it("저장소가 실패해 못 읽은 구획은 손상과 따로 알린다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const down = async () => {
      throw new Error("KV 일시 오류");
    };
    const detail = await readSessionHistory(
      { ...w, records: { ...w.records, readTranscript: down, readReport: down } },
      { keyId: ME, sessionId: "s1" },
    );
    expect(detail).toMatchObject({
      messages: null,
      report: null,
      unreadable: [],
      unavailable: ["transcript", "report"],
    });
  });

  it("못 읽는 구획이 있어도 지울 수 있다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(`transcript:${ME}:s1`, "{깨진 값");
    await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW });
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });
});

describe("목록에서 빠진 기록을 알려 준다", () => {
  it("읽을 수 없는 기록과 모르는 판의 기록의 세션 id 와 이유를 돌려준다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "ok", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "ok");
    w.records.putRaw(`session:${ME}:broken`, "{깨진 값");
    w.records.putRaw(`session:${ME}:future`, JSON.stringify({ ...record, sessionId: "future", schemaVersion: 2 }));
    w.records.putRaw(`session:${ME}:foreign`, JSON.stringify({ ...record, keyId: OTHER, sessionId: "foreign" }));

    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions.map((s) => s.sessionId)).toEqual(["ok"]);
    expect([...list.skipped].sort((a, b) => a.sessionId.localeCompare(b.sessionId))).toEqual([
      { sessionId: "broken", reason: "unreadable" },
      { sessionId: "foreign", reason: "foreign" },
      { sessionId: "future", reason: "version" },
    ]);
    // 화면이 치울 수 있는 것은 손상된 기록뿐이다. 모르는 판과 주인이 다른 기록은 넣지 않는다
    expect(list.unreadable).toEqual(["broken"]);
  });

  it("빠진 것이 없으면 빈 목록이다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "ok", reply: `끝 ${REPORT}` });
    expect(await listHistory(w, { keyId: ME, now: NOW })).toMatchObject({ skipped: [], unreadable: [] });
  });

  it("읽다가 저장소가 실패한 기록은 치울 대상이 아니다", async () => {
    const w = world();
    const records: SessionRecordStore = {
      ...w.records,
      listSummaries: async () => ({ summaries: [], skipped: [{ sessionId: "flaky", reason: "error" }] }),
    };
    expect((await listHistory({ ...w, records }, { keyId: ME, now: NOW })).unreadable).toEqual([]);
  });
});

describe("기록 본문이 깨진 세션의 지우기", () => {
  it("그 세션의 원문, 리포트, 진행 세션의 사본, 깨진 기록 키를 모두 지운다. 다른 세션은 그대로다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await playTurn(w, { key: ME, sessionId: "s2", reply: `끝 ${REPORT}` });
    w.records.putRaw(`session:${ME}:s1`, "{깨진 값");

    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).session).toBeNull();
    expect(w.records.keys()).toEqual([`report:${ME}:s2`, `session:${ME}:s2`, `transcript:${ME}:s2`]);
    expect(w.sessions.ids()).toEqual(["s2"]);
    // 다시 눌러도 없는 기록(404)이다
    await expect(deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
  });

  it("기록이 없거나, 모르는 판이거나, 본문이 남의 것이면 아무것도 지우지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "s1");
    // 기록이 없는 세션 id 자리에 원문만 남아 있는 경우
    w.records.putRaw(`transcript:${ME}:orphan`, JSON.stringify({ schemaVersion: 1, sessionId: "orphan", messages: [] }));
    for (const [id, raw] of [
      ["orphan", null],
      ["s1", JSON.stringify({ ...record, schemaVersion: 2 })],
      ["s1", JSON.stringify({ ...record, keyId: OTHER })],
    ] as const) {
      if (raw !== null) w.records.putRaw(`session:${ME}:${id}`, raw);
      const before = w.records.keys();
      await expect(deleteSessionHistory(w, { keyId: ME, sessionId: id, now: NOW })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
      expect(w.records.keys()).toEqual(before);
      expect(w.sessions.ids()).toContain("s1");
    }
  });
});

describe("기록을 읽다 실패한 지우기는 남의 진행 세션을 건드리지 않는다", () => {
  it("세션 id 가 다른 주체의 진행 세션이면 그 사본은 그대로다", async () => {
    const w = world();
    // 같은 세션 id 의 진행 세션이 OTHER 의 것이다
    await startSession(w, { key: OTHER, now: NOW, sessionId: "shared-id" });
    w.records.putRaw(`session:${ME}:shared-id`, "{깨진 값");
    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: "shared-id", now: NOW })).session).toBeNull();
    expect(w.sessions.ids()).toEqual(["shared-id"]);
  });
});

describe("기록을 읽다 저장소가 잠깐 실패한 지우기", () => {
  /** findRecord 가 처음 한 번만 던지는 저장소. 네트워크나 한도 오류를 흉내 낸다 */
  function flakyOnce(w: ReturnType<typeof world>) {
    let failed = false;
    const records: SessionRecordStore = {
      ...w.records,
      findRecord: async (keyId, sessionId) => {
        if (!failed) {
          failed = true;
          throw new Error("KV 일시 오류");
        }
        return w.records.findRecord(keyId, sessionId);
      },
    };
    return { ...w, records };
  }

  it("실패로 끝나고 원문, 리포트, 진행 세션의 사본, 기록이 모두 그대로다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const keys = w.records.keys();
    const before = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });

    await expect(deleteSessionHistory(flakyOnce(w), { keyId: ME, sessionId: "s1", now: NOW })).rejects.toThrow("KV 일시 오류");

    expect(w.records.keys()).toEqual(keys);
    expect(w.sessions.ids()).toEqual(["s1"]);
    expect(await readSessionHistory(w, { keyId: ME, sessionId: "s1" })).toEqual(before);
  });

  it("기록이 손상됐을 때만 원문과 리포트가 지워진다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(`session:${ME}:s1`, "{깨진 값");
    const deps = flakyOnce(w);

    // 첫 시도: 저장소가 실패했다. 값이 깨졌는지 아직 모른다. 아무것도 지우지 않는다
    await expect(deleteSessionHistory(deps, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toThrow("KV 일시 오류");
    expect(w.records.keys()).toEqual([`report:${ME}:s1`, `session:${ME}:s1`, `transcript:${ME}:s1`]);
    expect(w.sessions.ids()).toEqual(["s1"]);

    // 다시 시도: 읽혔고 값이 깨져 있다. 이제 지운다
    expect((await deleteSessionHistory(deps, { keyId: ME, sessionId: "s1", now: NOW })).session).toBeNull();
    expect(w.records.keys()).toEqual([]);
    expect(w.sessions.ids()).toEqual([]);
  });

  it("모르는 판의 기록은 읽기가 정상일 때도 아무것도 지워지지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "s1");
    w.records.putRaw(`session:${ME}:s1`, JSON.stringify({ ...record, schemaVersion: 2 }));
    const keys = w.records.keys();
    await expect(deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(w.records.keys()).toEqual(keys);
    expect(w.sessions.ids()).toEqual(["s1"]);
  });

  it("모르는 판의 기록은 한 번 던진 뒤 다시 시도해도 아무것도 지워지지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    const record = await recordOf(w.records, ME, "s1");
    w.records.putRaw(`session:${ME}:s1`, JSON.stringify({ ...record, schemaVersion: 2 }));
    const keys = w.records.keys();
    const deps = flakyOnce(w);

    await expect(deleteSessionHistory(deps, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toThrow("KV 일시 오류");
    expect(w.records.keys()).toEqual(keys);
    await expect(deleteSessionHistory(deps, { keyId: ME, sessionId: "s1", now: NOW })).rejects.toMatchObject({ code: "RECORD_NOT_FOUND" });
    expect(w.records.keys()).toEqual(keys);
    expect(w.sessions.ids()).toEqual(["s1"]);
  });
});

describe("기록 자리에 JSON 이지만 객체가 아닌 값이 있을 때", () => {
  it.each([
    ["null", "null"],
    ["숫자", "42"],
    ["배열", "[1,2]"],
    ["판은 맞는데 모양이 틀린 객체", JSON.stringify({ schemaVersion: 1, sessionId: "s1" })],
  ])("%s: 목록은 치울 대상으로 알리고, 상세는 없는 기록으로 숨기지 않으며, 지우기가 모두 치운다", async (_case, raw) => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    await playTurn(w, { key: ME, sessionId: "s2", reply: `끝 ${REPORT}` });
    w.records.putRaw(`session:${ME}:s1`, raw);

    const list = await listHistory(w, { keyId: ME, now: NOW });
    expect(list.sessions.map((s) => s.sessionId)).toEqual(["s2"]);
    expect(list.unreadable).toEqual(["s1"]);
    await expect(readSessionHistory(w, { keyId: ME, sessionId: "s1" })).rejects.toMatchObject({ name: "CorruptRecordError" });

    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).session).toBeNull();
    expect(w.records.keys()).toEqual([`report:${ME}:s2`, `session:${ME}:s2`, `transcript:${ME}:s2`]);
    expect(w.sessions.ids()).toEqual(["s2"]);
  });
});

describe("손상된 기록을 지우다 일부가 실패할 때", () => {
  async function damaged() {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(`session:${ME}:s1`, "{깨진 값");
    return w;
  }
  const down = async () => {
    throw new Error(`KV DELETE failed for report:${ME}:s1`);
  };

  it("남은 구획을 알려 주는 실패로 끝나고, 기록 키를 남겨 다시 지울 수 있게 한다", async () => {
    const w = await damaged();
    const err = await deleteSessionHistory(
      { ...w, records: { ...w.records, removeReport: down } },
      { keyId: ME, sessionId: "s1", now: NOW },
    ).catch((e) => e);
    expect(err).toMatchObject({ name: "IncompleteDeleteError", code: "DELETE_INCOMPLETE", status: 500, remaining: ["report", "record"] });
    expect(err.message).not.toContain(ME);
    // 응답에 실리는 details 도 비어 있다
    expect(err.details).toBeUndefined();
    expect(w.records.keys()).toEqual([`report:${ME}:s1`, `session:${ME}:s1`]);
    expect(w.sessions.ids()).toEqual([]);

    // 저장소가 돌아오면 다시 눌러 마저 지운다
    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: "s1", now: NOW })).session).toBeNull();
    expect(w.records.keys()).toEqual([]);
  });

  it("진행 세션의 사본을 지우지 못하면 live 가 남았다고 알린다", async () => {
    const w = await damaged();
    const sessions = { ...w.sessions, remove: down };
    const err = await deleteSessionHistory({ ...w, sessions }, { keyId: ME, sessionId: "s1", now: NOW }).catch((e) => e);
    expect(err.remaining).toEqual(["live", "record"]);
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });

  it("기록 키만 지우지 못하면 record 만 남았다고 알린다", async () => {
    const w = await damaged();
    const err = await deleteSessionHistory(
      { ...w, records: { ...w.records, removeRecord: down } },
      { keyId: ME, sessionId: "s1", now: NOW },
    ).catch((e) => e);
    expect(err.remaining).toEqual(["record"]);
    expect(w.records.keys()).toEqual([`session:${ME}:s1`]);
  });
});

describe("상세는 아는 필드만 내보낸다", () => {
  it("원문의 메시지에 더 있는 필드는 응답에 싣지 않는다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(
      `transcript:${ME}:s1`,
      JSON.stringify({
        schemaVersion: 1,
        sessionId: "s1",
        messages: [
          { role: "assistant", content: "질문", at: "2026-12-02T00:00:00.000Z", secret: "속마음" },
          { role: "user", content: "답", tokens: 9 },
        ],
        extra: "버려질 값",
      }),
    );
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail.messages).toEqual([
      { role: "assistant", content: "질문" },
      { role: "user", content: "답" },
    ]);
    expect(JSON.stringify(detail)).not.toContain("속마음");
    expect(JSON.stringify(detail)).not.toContain("버려질 값");
  });

  it("sessionId 가 없는 리포트는 읽지 못한 구획이다", async () => {
    const w = world();
    await playTurn(w, { key: ME, sessionId: "s1", reply: `끝 ${REPORT}` });
    w.records.putRaw(
      `report:${ME}:s1`,
      JSON.stringify({ schemaVersion: 1, date: "2026-12-02", question: "q", summary: "a", strengths: "b", weaknesses: "c", next: "d" }),
    );
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: "s1" });
    expect(detail).toMatchObject({ report: null, unreadable: ["report"] });
  });
});
