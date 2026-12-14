import { describe, it, expect } from "vitest";
import { classifySession } from "../../src/application/usecases/ClassifySession";
import { decideCandidate } from "../../src/application/usecases/DecideCandidate";
import { deleteSessionHistory } from "../../src/application/usecases/DeleteSessionHistory";
import { listHistory } from "../../src/application/usecases/ListHistory";
import { listExpressions } from "../../src/application/usecases/ListExpressions";
import { listReview } from "../../src/application/usecases/ListReview";
import { promoteExpressionToFaq } from "../../src/application/usecases/PromoteExpressionToFaq";
import { unapproveExpression } from "../../src/application/usecases/UnapproveExpression";
import { readSessionHistory } from "../../src/application/usecases/ReadSessionHistory";
import type {
  BudgetLedger,
  CandidateStore,
  ExpressionStore,
  InterviewerModel,
  KeyStore,
  ModelRequest,
  SessionStore,
} from "../../src/application/ports";
import type { KeyRecord } from "../../src/domain/access/KeyRecord";
import { CLASSIFY_COST_TURNS, MONTHLY_BUDGET_KRW } from "../../src/domain/budget/BudgetPolicy";
import { CLASSIFIER_MAX_TOKENS } from "../../src/domain/interview/Candidate";
import type { Expression } from "../../src/domain/interview/Expression";
import type { Message, Session } from "../../src/domain/interview/Session";
import type { SessionRecord } from "../../src/domain/interview/SessionRecord";
import { AppError, CorruptRecordError } from "../../src/errors";
import { candidateKey } from "../../src/infrastructure/kv/KvCandidateStore";
import { memoryCandidateStore } from "../../src/infrastructure/memory/MemoryCandidateStore";
import { memorySessionRecordStore } from "../../src/infrastructure/memory/MemorySessionRecordStore";

const ME = "owner:me@example.com";
const OTHER = "owner:other@example.com";
const REVIEWER = "invite:acme";
const NOW = new Date("2026-12-03T03:00:00.000Z");
const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";

const KEY_RECORDS: KeyRecord[] = [
  { role: "owner", key: ME },
  { role: "owner", key: OTHER },
  {
    role: "reviewer",
    key: REVIEWER,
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

const ANSWER = "운영에서 GC 멈춤이 2초까지 늘어서 힙 덤프를 떠 보고 캐시 크기를 줄였습니다.";
const MESSAGES: Message[] = [
  { role: "assistant", content: "GC 멈춤을 어떻게 줄였나요?" },
  { role: "user", content: ANSWER },
  { role: "assistant", content: "수고하셨습니다" },
];
const GOOD_OUTPUT = JSON.stringify([
  { turn: 1, quote: "힙 덤프를 떠 보고 캐시 크기를 줄였습니다.", text: "덤프로 원인을 찾고 캐시 크기를 줄였습니다." },
  { turn: 1, quote: "트래픽을 열 배로 늘렸습니다", text: "지어낸 사실입니다." },
]);

const record = (keyId: string, sessionId: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  schemaVersion: 1,
  sessionId,
  keyId,
  questionId: "java-gc-pause",
  question: "GC 질문",
  topic: "java",
  startedAt: "2026-12-02T01:00:00.000Z",
  endedAt: "2026-12-02T01:20:00.000Z",
  turnCount: 1,
  hasTranscript: true,
  hasReport: false,
  deletedAt: null,
  ...over,
});

function fakeModel(output: string | (() => never)) {
  const calls: ModelRequest[] = [];
  const model: InterviewerModel = {
    stream: async (req) => {
      calls.push(req);
      if (typeof output === "function") output();
      return (async function* () {
        yield output as string;
      })();
    },
  };
  return { model, calls };
}

function ledger(spent = 0) {
  let accrued = 0;
  const budget: BudgetLedger = {
    spent: async () => spent,
    accrue: async () => void (accrued += 1),
  };
  return { budget, accrued: () => accrued };
}

function memorySessions(): SessionStore {
  const store = new Map<string, Session>();
  return {
    find: async (id) => store.get(id) ?? null,
    save: async (s) => void store.set(s.sessionId, s),
    remove: async (id) => void store.delete(id),
  };
}

async function world(opts: { output?: string | (() => never); spent?: number } = {}) {
  const records = memorySessionRecordStore();
  const candidates = memoryCandidateStore();
  const { model, calls } = fakeModel(opts.output ?? GOOD_OUTPUT);
  const { budget, accrued } = ledger(opts.spent);
  for (const [keyId, sessionId] of [
    [ME, S1],
    [ME, S2],
    [OTHER, S1],
  ]) {
    await records.saveRecord(record(keyId, sessionId));
    await records.saveTranscript(keyId, { schemaVersion: 1, sessionId, messages: MESSAGES });
  }
  return { keys, records, candidates, model, budget, sessions: memorySessions(), calls, accrued };
}

async function rejection(p: Promise<unknown>): Promise<AppError> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  if (!(e instanceof AppError)) throw new Error(`AppError 가 아니다: ${String(e)}`);
  return e;
}

describe("classifySession", () => {
  it("소유자의 답에서 근거가 확인된 후보만 저장하고, 지어낸 근거의 후보는 버린다", async () => {
    const w = await world();
    const result = await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(result.candidates.map((c) => c.text)).toEqual(["덤프로 원인을 찾고 캐시 크기를 줄였습니다."]);
    expect(result.dropped).toBe(1);
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: ME, sessionId: S1 })]);
  });

  it("모델에 보내는 것은 분류 지시와 소유자의 답이다. 답은 <answer> 안에 있다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.calls).toHaveLength(1);
    expect(w.calls[0].system).toContain("3인칭");
    expect(w.calls[0].messages).toHaveLength(1);
    expect(w.calls[0].messages[0]).toMatchObject({ role: "user" });
    expect(w.calls[0].messages[0].content).toContain(`<answer>${ANSWER}</answer>`);
  });

  it(`모델이 응답한 뒤에 예산을 ${CLASSIFY_COST_TURNS}턴만큼 누적한다`, async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS);
  });

  it("예산이 다 찼으면 모델을 부르지 않고 503 이며 아무것도 저장하지 않는다", async () => {
    const w = await world({ spent: MONTHLY_BUDGET_KRW });
    const e = await rejection(classifySession(w, { keyId: ME, sessionId: S1, now: NOW }));
    expect([e.code, e.status]).toEqual(["BUDGET_EXCEEDED", 503]);
    expect(w.calls).toHaveLength(0);
    expect(w.candidates.keys()).toEqual([]);
  });

  it("모델 호출이 실패하면 누적하지 않고 저장하지 않아 다시 누를 수 있다", async () => {
    const w = await world({
      output: () => {
        throw new AppError("CLAUDE_API_ERROR", 502, "Claude API 오류 (403)");
      },
    });
    const e = await rejection(classifySession(w, { keyId: ME, sessionId: S1, now: NOW }));
    expect(e.code).toBe("CLAUDE_API_ERROR");
    expect(w.accrued()).toBe(0);
    expect(w.candidates.keys()).toEqual([]);
  });

  it("고를 것이 없어도 빈 문서를 저장해 같은 세션을 다시 돌리지 않는다", async () => {
    const w = await world({ output: "[]" });
    const result = await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(result.candidates).toEqual([]);
    const e = await rejection(classifySession(w, { keyId: ME, sessionId: S1, now: NOW }));
    expect([e.code, e.status]).toEqual(["CANDIDATES_EXIST", 409]);
    expect(w.calls).toHaveLength(1);
  });

  it("근거가 모두 답에 없으면 빈 문서를 버린 수와 함께 저장하고, 모델을 불렀으므로 예산을 쓴다", async () => {
    const w = await world({ output: JSON.stringify([{ turn: 1, quote: "지어낸 구절", text: "a" }, { turn: 1, quote: "또 지어낸 구절", text: "b" }]) });
    const result = await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(result).toMatchObject({ candidates: [], dropped: 2, calledModel: true });
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS);
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: S1 });
    expect(detail.candidates).toEqual([]);
    expect(detail.droppedCandidates).toBe(2);
  });

  it("결과 저장이 실패하면 예산은 이미 썼고 아무것도 남지 않는다. 다시 누르면 모델을 또 부르고 또 쓴다", async () => {
    const w = await world();
    let fail = true;
    const candidates: CandidateStore = {
      ...w.candidates,
      save: async (set) => {
        if (fail) throw new Error("KV down");
        await w.candidates.save(set);
      },
    };
    await expect(classifySession({ ...w, candidates }, { keyId: ME, sessionId: S1, now: NOW })).rejects.toThrow("KV down");
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS);
    expect(w.candidates.keys()).toEqual([]);
    fail = false;
    await classifySession({ ...w, candidates }, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.calls).toHaveLength(2);
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS * 2);
  });

  it("분류 중 표시가 있으면 모델을 부르지 않고 409 이고, 끝나면 표시를 지운다(성공과 실패 모두)", async () => {
    const w = await world();
    const of = { keyId: ME, sessionId: S1 };
    await w.candidates.claim(of);
    const e = await rejection(classifySession(w, { ...of, now: NOW }));
    expect([e.code, e.status]).toEqual(["CLASSIFY_IN_PROGRESS", 409]);
    expect(w.calls).toHaveLength(0);
    await w.candidates.release(of);

    const failing = await world({
      output: () => {
        throw new AppError("CLAUDE_API_ERROR", 502, "x");
      },
    });
    await rejection(classifySession(failing, { ...of, now: NOW }));
    expect(await failing.candidates.claim(of)).toBe(true);

    await classifySession(w, { ...of, now: NOW });
    expect(await w.candidates.claim(of)).toBe(true);
  });

  it("owner 가 아닌 키는 분류하지 않는다(KEYS 의 레코드로 판정)", async () => {
    const w = await world();
    for (const keyId of [REVIEWER, "owner:ghost@example.com"]) {
      const e = await rejection(classifySession(w, { keyId, sessionId: S1, now: NOW }));
      expect(e.status).toBe(403);
    }
    expect(w.calls).toHaveLength(0);
  });

  it("남의 세션, 없는 세션, 지운 세션은 분류하지 않는다", async () => {
    const w = await world();
    await w.records.saveRecord(record(ME, S2, { deletedAt: NOW.toISOString(), hasTranscript: false }));
    expect((await rejection(classifySession(w, { keyId: ME, sessionId: "nope", now: NOW }))).status).toBe(404);
    expect((await rejection(classifySession(w, { keyId: ME, sessionId: S2, now: NOW }))).code).toBe("TRANSCRIPT_GONE");
    // OTHER 의 S1 을 ME 로는 볼 수 없다. ME 의 S1 만 분류된다
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: ME, sessionId: S1 })]);
  });

  it("후보 자리에 손상된 값이 있으면 덮어쓰지 않는다", async () => {
    const w = await world();
    w.candidates.putRaw(candidateKey({ keyId: ME, sessionId: S1 }), "{깨짐");
    await expect(classifySession(w, { keyId: ME, sessionId: S1, now: NOW })).rejects.toBeInstanceOf(CorruptRecordError);
    expect(w.calls).toHaveLength(0);
  });
});

describe("classifySession: 리뷰에서 나온 경우 (C9K-430 PR #23 리뷰)", () => {
  it("끊긴 JSON 은 저장하지 않고 502 이며, 예산은 썼고 다시 누를 수 있다", async () => {
    const cut = GOOD_OUTPUT.slice(0, GOOD_OUTPUT.length - 15);
    const w = await world({ output: cut });
    const e = await rejection(classifySession(w, { keyId: ME, sessionId: S1, now: NOW }));
    expect([e.code, e.status]).toEqual(["CLASSIFIER_UNREADABLE", 502]);
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS);
    expect(w.candidates.keys()).toEqual([]);
    // 다시 누르면 409 가 아니라 다시 분류한다
    const again = await world();
    await classifySession({ ...again, records: w.records, candidates: w.candidates }, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: ME, sessionId: S1 })]);
  });

  it("거절이나 설명문처럼 배열이 아닌 답도 같다", async () => {
    const w = await world({ output: "죄송하지만 이 요청은 도와드릴 수 없습니다." });
    expect((await rejection(classifySession(w, { keyId: ME, sessionId: S1, now: NOW }))).code).toBe("CLASSIFIER_UNREADABLE");
    expect(w.candidates.keys()).toEqual([]);
  });

  it("출력 상한을 분류기용으로 크게 잡아 보낸다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.calls[0].maxTokens).toBe(CLASSIFIER_MAX_TOKENS);
  });

  it("모델을 기다리는 사이에 면접을 지우면 후보를 저장하지 않는다", async () => {
    const w = await world();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let called: () => void = () => undefined;
    const modelCalled = new Promise<void>((resolve) => (called = resolve));
    const slow: InterviewerModel = {
      stream: async () => {
        called();
        return (async function* () {
          await gate;
          yield GOOD_OUTPUT;
        })();
      },
    };
    const pending = classifySession({ ...w, model: slow }, { keyId: ME, sessionId: S1, now: NOW });
    const outcome = pending.then(
      () => null,
      (err: unknown) => err,
    );
    // 원문을 읽고 모델을 부른 뒤에 지운다. 그 전에 지우면 원문이 없어 다른 길로 실패한다
    await modelCalled;
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    release();
    const e = await outcome;
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("TRANSCRIPT_GONE");
    expect(w.candidates.keys()).toEqual([]);
  });

  it("저장 직전의 확인과 저장 사이에 면접을 지워도 후보가 남지 않고 409 다 (C9K-438)", async () => {
    const w = await world();
    // 확인(findRecord)을 지난 뒤, 저장 바로 앞에서 지우기가 끼어든 상황을 만든다
    const racing: CandidateStore = {
      ...w.candidates,
      save: async (set) => {
        await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
        await w.candidates.save(set);
      },
    };
    const e = await rejection(classifySession({ ...w, candidates: racing }, { keyId: ME, sessionId: S1, now: NOW }));
    expect(e.code).toBe("TRANSCRIPT_GONE");
    expect(w.candidates.keys()).toEqual([]);
    expect(w.accrued()).toBe(CLASSIFY_COST_TURNS);
  });

  it("지우기가 후보를 지운 뒤, 기록을 고치기 전에 분류가 저장하고 확인을 끝내도 후보가 남지 않는다 (C9K-438 PR #28 리뷰)", async () => {
    const w = await world();
    // 지우기의 진행 세션 사본 지우기(후보 remove 다음, 기록 고침 앞)에 게이트를 건다
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (open = resolve));
    let reached: () => void = () => undefined;
    const atGate = new Promise<void>((resolve) => (reached = resolve));
    const sessions: SessionStore = {
      ...w.sessions,
      remove: async (id) => {
        reached();
        await gate;
        await w.sessions.remove(id);
      },
    };
    // 분류는 저장 직전의 확인을 마친 뒤, 지우기를 시작해 게이트(후보를 지운 뒤)까지 보내고 저장한다
    let deleting: Promise<unknown> = Promise.resolve();
    const candidates: CandidateStore = {
      ...w.candidates,
      save: async (set) => {
        deleting = deleteSessionHistory({ ...w, sessions }, { keyId: ME, sessionId: S1, now: NOW });
        await atGate;
        await w.candidates.save(set);
      },
    };
    // 분류는 지우기가 기록을 고치기 전에 끝난다(사후 확인은 아직 살아 있는 기록을 본다)
    await classifySession({ ...w, candidates }, { keyId: ME, sessionId: S1, now: NOW });
    open();
    await deleting;

    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).session.deletedAt).not.toBeNull();
    expect(w.candidates.keys()).toEqual([]);
  });

  it("기록을 고친 뒤의 후보 지우기가 실패해도 지우기는 성공하고, 남은 것은 다시 보기가 알린다 (C9K-438 PR #28 리뷰)", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const saved = (await w.candidates.find({ keyId: ME, sessionId: S1 })) as { kind: "value"; value: unknown };
    let removes = 0;
    const racing: CandidateStore = {
      ...w.candidates,
      remove: async (of) => {
        removes += 1;
        if (removes > 1) throw new Error("KV 일시 오류");
        await w.candidates.remove(of);
        // 첫 지우기 바로 뒤에 겹친 분류가 저장했다
        await w.candidates.save(saved.value as Parameters<CandidateStore["save"]>[0]);
      },
    };
    const result = await deleteSessionHistory({ ...w, candidates: racing }, { keyId: ME, sessionId: S1, now: NOW });
    expect(result.session?.deletedAt).not.toBeNull();
    expect(removes).toBe(2);
    // 삼키지 않고 결과에 싣는다. 라우트가 로그로 남긴다 (C9K-441)
    expect(result.candidatesRetryError).toBeInstanceOf(Error);
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).leftoverCandidates).toBe(true);
  });

  it("저장 뒤의 확인에서 기록이 손상됐거나 모르는 판이면 방금 쓴 후보를 지우지 않는다. 사라졌으면 지운다 (C9K-438 PR #28 리뷰)", async () => {
    for (const [after, kept] of [
      ["corrupt", true],
      ["future", true],
      ["missing", false],
    ] as const) {
      const w = await world();
      let saved = false;
      const candidates: CandidateStore = {
        ...w.candidates,
        save: async (set) => {
          await w.candidates.save(set);
          saved = true;
        },
      };
      const records = {
        ...w.records,
        findRecord: async (keyId: string, sessionId: string) => {
          if (!saved) return w.records.findRecord(keyId, sessionId);
          if (after === "corrupt") return { kind: "corrupt" as const };
          if (after === "future") return { kind: "value" as const, value: { ...record(ME, S1), schemaVersion: 99 } };
          return { kind: "missing" as const };
        },
      };
      const outcome = await classifySession({ ...w, records, candidates }, { keyId: ME, sessionId: S1, now: NOW }).then(
        () => "ok",
        (e: unknown) => (e instanceof AppError ? e.code : String(e)),
      );
      expect([after, outcome]).toEqual([after, kept ? "ok" : "TRANSCRIPT_GONE"]);
      expect([after, w.candidates.keys().length]).toEqual([after, kept ? 1 : 0]);
    }
  });

  it("저장 뒤의 확인에서 저장소가 실패하면 방금 쓴 후보를 지우지 않고 결과를 돌려준다 (C9K-438)", async () => {
    const w = await world();
    let saved = false;
    const candidates: CandidateStore = {
      ...w.candidates,
      save: async (set) => {
        await w.candidates.save(set);
        saved = true;
      },
    };
    const records = {
      ...w.records,
      findRecord: async (keyId: string, sessionId: string) => {
        if (saved) throw new Error("KV 일시 오류");
        return w.records.findRecord(keyId, sessionId);
      },
    };
    const result = await classifySession({ ...w, records, candidates }, { keyId: ME, sessionId: S1, now: NOW });
    expect(result.candidates).toHaveLength(1);
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: ME, sessionId: S1 })]);
  });

  it("경쟁으로 지운 세션에 후보가 남으면 다시 보기가 그것을 알리고, 지우기를 다시 누르면 사라진다 (C9K-438)", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const doc = (await w.candidates.find({ keyId: ME, sessionId: S1 })) as { kind: "value"; value: unknown };
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).leftoverCandidates).toBe(false);
    await w.candidates.save(doc.value as Parameters<CandidateStore["save"]>[0]);

    const detail = await readSessionHistory(w, { keyId: ME, sessionId: S1 });
    expect(detail.leftoverCandidates).toBe(true);
    // 지운 세션의 후보 내용(답변 조각)은 내주지 않는다
    expect(detail.candidates).toBeNull();

    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).leftoverCandidates).toBe(false);
  });

  it("손상된 후보 문서가 지운 세션에 남아도 남은 것으로 알린다. 저장소가 실패하면 남았다고 하지 않고 확인하지 못했다고 알린다 (C9K-438, C9K-441)", async () => {
    const w = await world();
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    w.candidates.putRaw(candidateKey({ keyId: ME, sessionId: S1 }), "{깨짐");
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).leftoverCandidates).toBe(true);
    const failing: CandidateStore = {
      ...w.candidates,
      find: async () => {
        throw new Error("KV down");
      },
    };
    const detail = await readSessionHistory({ ...w, candidates: failing }, { keyId: ME, sessionId: S1 });
    expect(detail.leftoverCandidates).toBe(false);
    // 화면이 "후보도 함께 지웠습니다"라고 단정하지 않도록 구획을 내주지 못했다고 싣는다
    expect(detail.unavailable).toEqual(["candidates"]);
  });

  it("지운 세션에 남은 후보 문서는 지우기를 다시 누르면 치워진다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const doc = (await w.candidates.find({ keyId: ME, sessionId: S1 })) as { kind: "value"; value: unknown };
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    // 겹친 분류가 지운 뒤에 저장한 상황을 만든다
    await w.candidates.save(doc.value as Parameters<CandidateStore["save"]>[0]);
    expect(w.candidates.keys()).toHaveLength(1);
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.candidates.keys()).toEqual([]);
  });

  it("지운 세션에 남은 후보는 승인 목록에 나오지 않고 승인할 수 없다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const doc = (await w.candidates.find({ keyId: ME, sessionId: S1 })) as { kind: "value"; value: unknown };
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    await w.candidates.save(doc.value as Parameters<CandidateStore["save"]>[0]);

    const review = await listReview(w, { keyId: ME });
    expect(review.pending).toEqual([]);
    const e = await rejection(
      decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "approve" }, now: NOW }),
    );
    expect(e.status).toBe(404);
  });

  it("truncated 일 때 몇 턴을 봤는지 돌려주고 다시 보기에서도 읽힌다", async () => {
    const w = await world();
    const long = "가".repeat(7_000);
    await w.records.saveTranscript(ME, {
      schemaVersion: 1,
      sessionId: S2,
      messages: [
        { role: "assistant", content: "q1" },
        { role: "user", content: `${ANSWER} ${long}` },
        { role: "assistant", content: "q2" },
        { role: "user", content: long },
      ],
    });
    const result = await classifySession(w, { keyId: ME, sessionId: S2, now: NOW });
    expect(result).toMatchObject({ truncated: true, consideredTurns: 1 });
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: S2 });
    expect(detail).toMatchObject({ candidatesTruncated: true, consideredTurns: 1 });
  });
});

describe("decideCandidate", () => {
  it("고쳐서 승인하고, 다시 정하려 하면 409 다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const approved = await decideCandidate(w, {
      keyId: ME,
      sessionId: S1,
      candidateId: "c1",
      decision: { kind: "approve", text: "고친 문단입니다." },
      now: NOW,
    });
    expect(approved).toMatchObject({ status: "approved", approvedText: "고친 문단입니다." });
    const e = await rejection(
      decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "discard" }, now: NOW }),
    );
    expect([e.code, e.status]).toEqual(["CANDIDATE_DECIDED", 409]);
  });

  it("남의 주체로는 같은 세션 id 의 후보에 닿지 못한다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const e = await rejection(
      decideCandidate(w, { keyId: OTHER, sessionId: S1, candidateId: "c1", decision: { kind: "discard" }, now: NOW }),
    );
    expect([e.code, e.status]).toEqual(["CANDIDATE_NOT_FOUND", 404]);
  });

  it("문서 본문의 주인이 요청과 다르면 없는 것으로 본다", async () => {
    const w = await world();
    await classifySession(w, { keyId: OTHER, sessionId: S1, now: NOW });
    const others = (await w.candidates.find({ keyId: OTHER, sessionId: S1 })) as { kind: "value"; value: object };
    // 내 자리에 남의 본문이 들어 있는 경우(어댑터를 거치지 않고 고친 값)
    w.candidates.putRaw(candidateKey({ keyId: ME, sessionId: S1 }), JSON.stringify(others.value));
    const e = await rejection(
      decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "discard" }, now: NOW }),
    );
    expect([e.code, e.status]).toEqual(["CANDIDATE_NOT_FOUND", 404]);
  });

  it("owner 가 아닌 키는 승인 목록도 결정도 할 수 없다(KEYS 의 레코드로 판정)", async () => {
    const w = await world();
    for (const keyId of [REVIEWER, "owner:ghost@example.com"]) {
      expect((await rejection(listReview(w, { keyId }))).status).toBe(403);
      const e = await rejection(
        decideCandidate(w, { keyId, sessionId: S1, candidateId: "c1", decision: { kind: "discard" }, now: NOW }),
      );
      expect(e.status).toBe(403);
    }
  });

  it("빈 글로 승인하면 400 이다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const e = await rejection(
      decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "approve", text: " " }, now: NOW }),
    );
    expect(e.status).toBe(400);
  });
});

describe("listReview", () => {
  it("대기 중인 후보가 있는 세션과 아직 뽑지 않은 세션을 가른다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const review = await listReview(w, { keyId: ME });
    expect(review.pending.map((g) => [g.sessionId, g.candidates.map((c) => c.id)])).toEqual([[S1, ["c1"]]]);
    expect(review.pending[0].session?.question).toBe("GC 질문");
    expect(review.unclassified.map((s) => s.sessionId)).toEqual([S2]);
    expect(JSON.stringify(review)).not.toContain(ME);
  });

  it("다 정한 세션은 대기 목록에도, 뽑지 않은 목록에도 없다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    await decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "discard" }, now: NOW });
    const review = await listReview(w, { keyId: ME });
    expect(review.pending).toEqual([]);
    expect(review.unclassified.map((s) => s.sessionId)).toEqual([S2]);
  });

  it("읽지 못한 후보 문서의 세션은 뽑지 않은 세션으로 보이지 않는다", async () => {
    const w = await world();
    w.candidates.putRaw(candidateKey({ keyId: ME, sessionId: S2 }), "{깨짐");
    const review = await listReview(w, { keyId: ME });
    expect(review.unclassified.map((s) => s.sessionId)).toEqual([S1]);
    expect(review.skipped).toEqual([{ sessionId: S2, reason: "unreadable" }]);
  });
});

describe("다시 보기, 지우기, 통계에 후보가 붙는다", () => {
  it("다시 보기는 뽑기 전이면 null, 뽑은 뒤에는 처리 결과까지 준다", async () => {
    const w = await world();
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).candidates).toBeNull();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    await decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "approve" }, now: NOW });
    const detail = await readSessionHistory(w, { keyId: ME, sessionId: S1 });
    expect(detail.candidates).toEqual([
      expect.objectContaining({ id: "c1", status: "approved", evidence: { turn: 1, quote: "힙 덤프를 떠 보고 캐시 크기를 줄였습니다." } }),
    ]);
  });

  it("후보 문서가 손상됐으면 그 구획만 읽지 못했다고 하고, 저장소가 실패하면 내주지 못했다고 한다", async () => {
    const w = await world();
    w.candidates.putRaw(candidateKey({ keyId: ME, sessionId: S1 }), "{깨짐");
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).unreadable).toEqual(["candidates"]);
    const failing: CandidateStore = {
      ...w.candidates,
      find: async () => {
        throw new Error("KV down");
      },
    };
    const detail = await readSessionHistory({ ...w, candidates: failing }, { keyId: ME, sessionId: S1 });
    expect(detail.unavailable).toEqual(["candidates"]);
    expect(detail.messages).not.toBeNull();
  });

  it("세션을 지우면 그 세션의 후보도 지우고, 남의 후보는 남는다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    await classifySession(w, { keyId: OTHER, sessionId: S1, now: NOW });
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: OTHER, sessionId: S1 })]);
    expect((await readSessionHistory(w, { keyId: ME, sessionId: S1 })).candidates).toBeNull();
  });

  it("기록을 읽다 저장소가 실패하면 후보도 지우지 않는다(7a 의 지우기 계약)", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const records = {
      ...w.records,
      findRecord: async () => {
        throw new Error("KV down");
      },
    };
    await expect(deleteSessionHistory({ ...w, records }, { keyId: ME, sessionId: S1, now: NOW })).rejects.toThrow("KV down");
    expect(w.candidates.keys()).toEqual([candidateKey({ keyId: ME, sessionId: S1 })]);
  });

  it("기록이 손상됐으면 후보와 깨진 기록 키까지 치운다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    w.records.putRaw(`session:${ME}:${S1}`, "{깨짐");
    expect((await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW })).session).toBeNull();
    expect(w.candidates.keys()).toEqual([]);
    expect(await w.records.findRecord(ME, S1)).toEqual({ kind: "missing" });
  });

  it("기록이 손상됐는데 후보를 지우지 못하면 candidates 가 남았다고 알리고 기록 키를 남긴다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    w.records.putRaw(`session:${ME}:${S1}`, "{깨짐");
    const candidates: CandidateStore = {
      ...w.candidates,
      remove: async () => {
        throw new Error("KV 일시 오류");
      },
    };
    const err = await deleteSessionHistory({ ...w, candidates }, { keyId: ME, sessionId: S1, now: NOW }).catch((e) => e);
    expect(err).toMatchObject({ name: "IncompleteDeleteError", remaining: ["candidates", "record"] });
    expect((await w.records.findRecord(ME, S1)).kind).toBe("corrupt");
  });

  it("통계는 지운 세션과 기록이 없는 세션의 후보를 세지 않는다 (C9K-438)", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    await classifySession(w, { keyId: ME, sessionId: S2, now: NOW });
    const doc = (await w.candidates.find({ keyId: ME, sessionId: S1 })) as { kind: "value"; value: unknown };
    await deleteSessionHistory(w, { keyId: ME, sessionId: S1, now: NOW });
    // 겹친 분류가 지운 뒤에 저장한 문서
    await w.candidates.save(doc.value as Parameters<CandidateStore["save"]>[0]);
    // 기록이 아예 없는 세션의 문서
    const S3 = "33333333-3333-4333-8333-333333333333";
    const orphan = { ...(doc.value as object), sessionId: S3 } as Parameters<CandidateStore["save"]>[0];
    await w.candidates.save(orphan);

    const { stats } = await listHistory(w, { keyId: ME, now: NOW });
    expect(stats.candidates).toEqual({ total: 1, pending: 1, approved: 0, discarded: 0 });
  });

  it("목록에서 빠진(읽다 실패한) 기록의 후보는 계속 센다. 일시적인 실패로 건수가 줄지 않게 (C9K-438)", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    const records = {
      ...w.records,
      listSummaries: async (keyId: string) => {
        const listing = await w.records.listSummaries(keyId);
        return {
          summaries: listing.summaries.filter((s) => s.sessionId !== S1),
          skipped: [...listing.skipped, { sessionId: S1, reason: "error" as const }],
        };
      },
    };
    const { stats } = await listHistory({ ...w, records }, { keyId: ME, now: NOW });
    expect(stats.candidates).toEqual({ total: 1, pending: 1, approved: 0, discarded: 0 });
  });

  it("통계에 상태별 후보 건수가 붙고, 후보 목록을 못 읽으면 그것만 null 이다", async () => {
    const w = await world();
    await classifySession(w, { keyId: ME, sessionId: S1, now: NOW });
    await decideCandidate(w, { keyId: ME, sessionId: S1, candidateId: "c1", decision: { kind: "approve" }, now: NOW });
    const { stats } = await listHistory(w, { keyId: ME, now: NOW });
    expect(stats.candidates).toEqual({ total: 1, pending: 0, approved: 1, discarded: 0 });
    const failing: CandidateStore = {
      ...w.candidates,
      list: async () => {
        throw new Error("KV down");
      },
    };
    const degraded = await listHistory({ ...w, candidates: failing }, { keyId: ME, now: NOW });
    expect(degraded.stats.candidates).toBeNull();
    expect(degraded.stats.total).toBe(2);
  });
});

describe("승인 취소 (C9K-467)", () => {
  function memoryExpressionStore(initial: Expression[]): ExpressionStore & { all: () => Expression[]; writes: number } {
    const byRef = new Map(initial.map((e) => [e.ref, e]));
    const store = {
      writes: 0,
      all: () => [...byRef.values()],
      list: async () => [...byRef.values()],
      find: async (ref: string) => byRef.get(ref) ?? null,
      setStatus: async (ref: string, status: Expression["status"]) => {
        store.writes += 1;
        const found = byRef.get(ref);
        if (found) byRef.set(ref, { ...found, status });
      },
    };
    return store;
  }
  const published = (sessionId: string, candidateId: string, approvedAt = "2026-12-03"): Expression => ({
    ref: `${sessionId}:${candidateId}`,
    approvedAt,
    status: "published",
    text: "덤프로 원인을 찾았습니다.",
  });

  it("published 표현을 draft 로 내리고 지우지 않는다", async () => {
    const expressions = memoryExpressionStore([published(S1, "c1"), published(S1, "c2")]);
    const result = await unapproveExpression({ keys, expressions }, { keyId: ME, sessionId: S1, candidateId: "c1" });
    expect(result.status).toBe("draft");
    expect(expressions.all().map((e) => [e.ref, e.status])).toEqual([
      [`${S1}:c1`, "draft"],
      [`${S1}:c2`, "published"],
    ]);
  });

  it("이미 draft 면 다시 쓰지 않고 그대로 돌려준다", async () => {
    const expressions = memoryExpressionStore([{ ...published(S1, "c1"), status: "draft" }]);
    const result = await unapproveExpression({ keys, expressions }, { keyId: ME, sessionId: S1, candidateId: "c1" });
    expect(result.status).toBe("draft");
    expect(expressions.writes).toBe(0);
  });

  it("없는 표현은 EXPRESSION_NOT_FOUND 다", async () => {
    const expressions = memoryExpressionStore([]);
    const e = await unapproveExpression({ keys, expressions }, { keyId: ME, sessionId: S1, candidateId: "c1" }).catch((x) => x);
    expect(e).toBeInstanceOf(AppError);
    expect([e.code, e.status]).toEqual(["EXPRESSION_NOT_FOUND", 404]);
  });

  it.each([REVIEWER, "owner:unknown@example.com"])("소유자가 아니면(%s) 403 이고 파일을 건드리지 않는다", async (keyId) => {
    const expressions = memoryExpressionStore([published(S1, "c1")]);
    const e = await unapproveExpression({ keys, expressions }, { keyId, sessionId: S1, candidateId: "c1" }).catch((x) => x);
    expect([e.code, e.status]).toEqual(["ACCESS_FORBIDDEN", 403]);
    expect(expressions.writes).toBe(0);
    expect(expressions.all()[0].status).toBe("published");
    const listed = await listExpressions({ keys, expressions }, { keyId }).catch((x) => x);
    expect(listed.code).toBe("ACCESS_FORBIDDEN");
  });

  it("목록은 승인한 날의 최근 순이다", async () => {
    const expressions = memoryExpressionStore([published(S1, "c1", "2026-12-01"), published(S2, "c1", "2026-12-03")]);
    const list = await listExpressions({ keys, expressions }, { keyId: ME });
    expect(list.map((e) => e.ref)).toEqual([`${S2}:c1`, `${S1}:c1`]);
  });

  describe("FAQ 로 올리기 (C9K-436)", () => {
    function memoryFaqDrafts(existing: string[] = []) {
      const files = new Map<string, string>(existing.map((slug) => [slug, "원래 답"]));
      return {
        files,
        create: async (slug: string, body: string) => {
          if (files.has(slug)) return false;
          files.set(slug, body);
          return true;
        },
      };
    }
    const input = (over: Partial<{ keyId: string; candidateId: string; slug: string; question: string }> = {}) => ({
      keyId: ME,
      sessionId: S1,
      candidateId: "c1",
      slug: "gc-pause",
      question: "GC 멈춤은 어떻게 풀었나요?",
      now: NOW,
      ...over,
    });

    it("새 FAQ 파일을 draft 로 만들고 표현 파일은 건드리지 않는다", async () => {
      const expressions = memoryExpressionStore([published(S1, "c1")]);
      const faqDrafts = memoryFaqDrafts();
      expect(await promoteExpressionToFaq({ keys, expressions, faqDrafts }, input())).toEqual({ slug: "gc-pause" });
      const body = faqDrafts.files.get("gc-pause") ?? "";
      expect(body).toContain("status: draft");
      expect(body).toContain("updatedAt: 2026-12-03");
      expect(body).toContain("덤프로 원인을 찾았습니다.");
      expect(expressions.writes).toBe(0);
    });

    it("같은 slug 가 있으면 409 FAQ_EXISTS 이고 덮어쓰지 않는다", async () => {
      const expressions = memoryExpressionStore([published(S1, "c1")]);
      const faqDrafts = memoryFaqDrafts(["gc-pause"]);
      const e = await promoteExpressionToFaq({ keys, expressions, faqDrafts }, input()).catch((x) => x);
      expect([e.code, e.status]).toEqual(["FAQ_EXISTS", 409]);
      expect(faqDrafts.files.get("gc-pause")).toBe("원래 답");
    });

    it("없는 표현은 404, 틀린 slug 나 질문은 400 이고 파일을 만들지 않는다", async () => {
      const expressions = memoryExpressionStore([published(S1, "c1")]);
      const faqDrafts = memoryFaqDrafts();
      const deps = { keys, expressions, faqDrafts };
      const missing = await promoteExpressionToFaq(deps, input({ candidateId: "c2" })).catch((x) => x);
      expect([missing.code, missing.status]).toEqual(["EXPRESSION_NOT_FOUND", 404]);
      const badSlug = await promoteExpressionToFaq(deps, input({ slug: "../x" })).catch((x) => x);
      expect([badSlug.code, badSlug.status]).toEqual(["VALIDATION_ERROR", 400]);
      const badQuestion = await promoteExpressionToFaq(deps, input({ question: " " })).catch((x) => x);
      expect([badQuestion.code, badQuestion.status]).toEqual(["VALIDATION_ERROR", 400]);
      expect(faqDrafts.files.size).toBe(0);
    });

    it.each([REVIEWER, "owner:unknown@example.com"])("소유자가 아니면(%s) 403 이고 파일을 만들지 않는다", async (keyId) => {
      const expressions = memoryExpressionStore([published(S1, "c1")]);
      const faqDrafts = memoryFaqDrafts();
      const e = await promoteExpressionToFaq({ keys, expressions, faqDrafts }, input({ keyId })).catch((x) => x);
      expect([e.code, e.status]).toEqual(["ACCESS_FORBIDDEN", 403]);
      expect(faqDrafts.files.size).toBe(0);
    });
  });
});
