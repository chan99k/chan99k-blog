import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { InterviewerModel, ModelRequest } from "../../src/application/ports";
import { answerDrillTurn } from "../../src/application/usecases/AnswerDrillTurn";
import type { Drill } from "../../src/domain/drill/Drill";
import { newSession } from "../../src/domain/interview/Session";
import { kvBudgetLedger } from "../../src/infrastructure/kv/KvBudgetLedger";
import { kvCorpusReader } from "../../src/infrastructure/kv/KvCorpusReader";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";
import { kvSessionStore } from "../../src/infrastructure/kv/KvSessionStore";

const KEY = "owner:x";
const DATE = "2026-09-28";
const NOW = new Date("2026-09-28T00:00:00Z");
const SESSION = "s1";

/** 모델만 외부 경계라 가짜로 바꾼다. 정해 둔 답을 차례로 흘리고 받은 요청을 기록한다 */
function scriptedModel(replies: string[]): InterviewerModel & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  return {
    requests,
    stream: async (request) => {
      requests.push(request);
      const reply = replies.shift() ?? "";
      return (async function* () {
        yield reply;
      })();
    },
  };
}

const failingModel: InterviewerModel = {
  stream: async () => {
    throw new Error("upstream 502");
  },
};

const tail = (turn: number, self: string, verdict: string, extra = "") =>
  `\n<self turn="${turn}">${self}</self><verdict turn="${turn}">${verdict}</verdict><reason>근거가 약하다</reason>${extra}`;

const openDrill = (over: Partial<Drill> = {}): Drill => ({
  schemaVersion: 1,
  id: "01900000-0000-7000-8000-000000000000",
  keyId: KEY,
  date: DATE,
  postSlug: "a",
  status: "open",
  sessionId: SESSION,
  openedAt: NOW.toISOString(),
  closedAt: null,
  ...over,
});

async function seed(drill: Drill = openDrill()) {
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  await env.CORPUS.put("posts:a", "# 멱등성\n본문 a");
  await env.CORPUS.put("posts:b", "본문 b");
  await kvDrillStore(env.DRILLS).saveDrill(drill);
  await kvSessionStore(env.SESSIONS).save(newSession(SESSION, KEY, NOW.toISOString()));
}

function depsWith(model: InterviewerModel) {
  return {
    drills: kvDrillStore(env.DRILLS),
    corpus: kvCorpusReader(env.CORPUS),
    sessions: kvSessionStore(env.SESSIONS),
    budget: kvBudgetLedger(env.COUNTERS),
    model,
  };
}

/** 한 턴을 끝까지 흘린다. 라우트가 하는 일과 같다 */
async function turn(model: InterviewerModel, content: string) {
  const r = await answerDrillTurn(depsWith(model), { keyId: KEY, date: DATE, content, now: NOW });
  let full = "";
  for await (const chunk of r.stream) full += chunk;
  return r.onComplete(full);
}

const stuckKeys = async () =>
  (await env.DRILLS.list({ prefix: `stuck:${KEY}:` })).keys.map((k) => k.name);

describe("AnswerDrillTurn", () => {
  it("턴 1(시작)은 기록을 남기지 않고, 프롬프트에는 오늘의 글 하나만 들어간다", async () => {
    await seed();
    const model = scriptedModel(["멱등성이 뭔가요?"]);

    const finish = await turn(model, "시작");

    expect(finish).toEqual({ turn: 1, selfReport: null, modelVerdict: null, done: false });
    expect(await stuckKeys()).toEqual([]);
    expect(model.requests[0].system).toContain("본문 a");
    expect(model.requests[0].system).not.toContain("본문 b");
  });

  it("턴 2는 꼬리를 읽어 기록 한 건을 쓰고, 질문은 꼬리를 벗긴 직전 답이다", async () => {
    await seed();
    const model = scriptedModel([
      "멱등성이 뭔가요?",
      "왜 그렇죠?" + tail(2, "stuck", "insufficient"),
    ]);
    await turn(model, "시작");

    const finish = await turn(model, "잘 모르겠어요");

    expect(finish).toEqual({ turn: 2, selfReport: "stuck", modelVerdict: "insufficient", done: false });
    expect(await stuckKeys()).toEqual([`stuck:${KEY}:${DATE}:02`]);
    const [record] = await kvDrillStore(env.DRILLS).listStuck(KEY, "2026-09");
    expect(record).toMatchObject({
      keyId: KEY,
      date: DATE,
      postSlug: "a",
      turn: 2,
      question: "멱등성이 뭔가요?",
      answer: "잘 모르겠어요",
      selfReport: "stuck",
      modelVerdict: "insufficient",
      modelReason: "근거가 약하다",
      createdAt: NOW.toISOString(),
    });
    expect(record.id[14]).toBe("7");
  });

  it("직전 답에 꼬리가 있으면 question에서 벗긴다", async () => {
    await seed();
    const model = scriptedModel([
      "첫 질문",
      "둘째 질문" + tail(2, "answered", "sufficient"),
      "셋째 질문" + tail(3, "answered", "sufficient"),
    ]);
    await turn(model, "시작");
    await turn(model, "답 1");
    await turn(model, "답 2");

    const records = await kvDrillStore(env.DRILLS).listStuck(KEY, "2026-09");
    expect(records.map((r) => r.question)).toEqual(["첫 질문", "둘째 질문"]);
  });

  it("꼬리가 없으면 세 필드가 null인 기록을 쓴다 (AC10)", async () => {
    await seed();
    const model = scriptedModel(["첫 질문", "꼬리 없는 답"]);
    await turn(model, "시작");

    const finish = await turn(model, "답");

    expect(finish).toEqual({ turn: 2, selfReport: null, modelVerdict: null, done: false });
    const [record] = await kvDrillStore(env.DRILLS).listStuck(KEY, "2026-09");
    expect(record).toMatchObject({ selfReport: null, modelVerdict: null, modelReason: null });
  });

  it("<done/>이면 closed가 되고 다음 턴은 409 DRILL_NOT_OPEN", async () => {
    await seed();
    const model = scriptedModel(["첫 질문", "마무리" + tail(2, "answered", "sufficient", "<done/>")]);
    await turn(model, "시작");

    const finish = await turn(model, "답");

    expect(finish.done).toBe(true);
    const drill = await kvDrillStore(env.DRILLS).findDrill(KEY, DATE);
    expect(drill).toMatchObject({ status: "closed", closedAt: NOW.toISOString() });
    await expect(turn(model, "또 답")).rejects.toMatchObject({ code: "DRILL_NOT_OPEN", status: 409 });
  });

  it("<done/>이 없어도 턴 5에서 닫는다 (E7)", async () => {
    await seed();
    const model = scriptedModel([
      "q1",
      "q2" + tail(2, "answered", "sufficient"),
      "q3" + tail(3, "answered", "sufficient"),
      "q4" + tail(4, "answered", "sufficient"),
      "q5" + tail(5, "answered", "sufficient"),
    ]);
    await turn(model, "시작");
    await turn(model, "a2");
    await turn(model, "a3");
    await turn(model, "a4");

    const finish = await turn(model, "a5");

    expect(finish).toMatchObject({ turn: 5, done: true });
    expect((await kvDrillStore(env.DRILLS).findDrill(KEY, DATE))?.status).toBe("closed");
    expect(await stuckKeys()).toHaveLength(4);
  });

  it("모델 호출이 실패하면 기록을 쓰지 않는다 (AC12 유스케이스 절반)", async () => {
    await seed();
    await turn(scriptedModel(["첫 질문"]), "시작");

    await expect(turn(failingModel, "답")).rejects.toThrow("upstream 502");

    expect(await stuckKeys()).toEqual([]);
  });

  it("드릴이 없으면 404 DRILL_NOT_FOUND", async () => {
    await expect(turn(scriptedModel([]), "시작")).rejects.toMatchObject({
      code: "DRILL_NOT_FOUND",
      status: 404,
    });
  });

  it("pending 드릴에는 409 DRILL_NOT_OPEN", async () => {
    await seed(openDrill({ status: "pending", sessionId: null, openedAt: null }));
    await expect(turn(scriptedModel([]), "시작")).rejects.toMatchObject({
      code: "DRILL_NOT_OPEN",
      status: 409,
    });
  });

  it("글이 CORPUS에서 사라졌으면 500 CORPUS_READ_ERROR", async () => {
    await seed(openDrill({ postSlug: "gone" }));
    await expect(turn(scriptedModel(["x"]), "시작")).rejects.toMatchObject({
      code: "CORPUS_READ_ERROR",
      status: 500,
    });
  });
});
