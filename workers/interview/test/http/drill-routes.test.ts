import { env, SELF, fetchMock } from "cloudflare:test";
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import type { Drill } from "../../src/domain/drill/Drill";
import type { StuckRecord } from "../../src/domain/drill/StuckRecord";
import { sign } from "../../src/infrastructure/crypto/token";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";
import { budgetPrefix } from "../../src/infrastructure/kv/KvBudgetLedger";

const OWNER = "owner:me@example.com";
const REVIEWER = "rev:drill";
const DATE = "2026-09-28";
const BASE = "https://example.com/api/admin/drill";

let ownerCookie: string;
let reviewerCookie: string;

beforeAll(async () => {
  await env.KEYS.put(OWNER, JSON.stringify({ role: "owner", key: OWNER, tier: "sonnet" }));
  await env.KEYS.put(
    REVIEWER,
    JSON.stringify({
      role: "reviewer",
      key: REVIEWER,
      tier: "sonnet",
      company: "테스트회사",
      totalLimit: 15,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      issuedAt: new Date().toISOString(),
    }),
  );
  await env.CORPUS.put("persona:default", "너는 채용 면접관이다");
  ownerCookie = `trial_token=${await sign(OWNER, env.TOKEN_SIGNING_SECRET)}`;
  reviewerCookie = `trial_token=${await sign(REVIEWER, env.TOKEN_SIGNING_SECRET)}`;
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

afterEach(async () => {
  const { keys } = await env.COUNTERS.list({ prefix: budgetPrefix(new Date()) });
  await Promise.all(keys.map((k: { name: string }) => env.COUNTERS.delete(k.name)));
});

/** 모델 답을 조각으로 나눠 흘린다. 꼬리가 조각 경계에 걸려도 새지 않는지 보려는 것이다 */
function mockClaude(chunks: string[]) {
  const body =
    chunks
      .map(
        (text) =>
          `data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })}\n\n`,
      )
      .join("") + 'data: {"type":"message_stop"}\n\n';
  fetchMock
    .get("https://api.anthropic.com")
    .intercept({ path: "/v1/messages", method: "POST" })
    .reply(200, body, { headers: { "content-type": "text/event-stream" } });
}

function mockClaudeFailure() {
  fetchMock
    .get("https://api.anthropic.com")
    .intercept({ path: "/v1/messages", method: "POST" })
    .reply(500, "upstream down");
}

const pending = (over: Partial<Drill> = {}): Drill => ({
  schemaVersion: 1,
  id: "01900000-0000-7000-8000-000000000000",
  keyId: OWNER,
  date: DATE,
  postSlug: "a",
  status: "pending",
  sessionId: null,
  openedAt: null,
  closedAt: null,
  ...over,
});

async function seedPending(over: Partial<Drill> = {}) {
  await env.CORPUS.put("posts:a", "본문 a");
  await kvDrillStore(env.DRILLS).saveDrill(pending(over));
}

const get = (path: string, cookie = ownerCookie) =>
  SELF.fetch(`${BASE}${path}`, { headers: { cookie } });

const post = (path: string, body: unknown = {}, cookie = ownerCookie) =>
  SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });

async function frames(res: Response): Promise<Record<string, unknown>[]> {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));
}

const textOf = (fs: Record<string, unknown>[]) =>
  fs.filter((f) => f.type === "text").map((f) => f.text).join("");

async function enter(): Promise<{ drill: Drill; messages: { role: string; content: string }[] }> {
  const res = await get(`/${DATE}`);
  expect(res.status).toBe(200);
  return res.json();
}

const stuckKeys = async () =>
  (await env.DRILLS.list({ prefix: `stuck:${OWNER}:` })).keys.map((k) => k.name);

const TAIL_2 = `<self turn="2">stuck</self><verdict turn="2">insufficient</verdict><reason>근거가 약하다</reason>`;

describe("GET /api/admin/drill/:date", () => {
  it("pending을 open으로 바꾸고 세션을 연다. 두 번째 GET은 같은 세션이다 (AC7)", async () => {
    await seedPending();

    const first = await enter();
    const second = await enter();

    expect(first.drill.status).toBe("open");
    expect(first.drill.sessionId).toBeTruthy();
    expect(first.drill.openedAt).toBeTruthy();
    expect(first.messages).toEqual([]);
    expect(second.drill.sessionId).toBe(first.drill.sessionId);
    // 세션이 빈 채로 열려야 한다. 기본 면접 질문이 깔리면 오늘의 글과 무관한 질문이 섞인다
    expect(second.messages).toEqual([]);
  });

  it("없는 날짜는 404, 형식이 틀린 날짜는 400", async () => {
    expect((await get("/2026-01-01")).status).toBe(404);
    expect((await get("/2026-9-1")).status).toBe(400);
  });

  it("월이 범위를 벗어나면 400", async () => {
    const res = await get("/2026-13-01");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("2월 30일은 400", async () => {
    expect((await get("/2026-02-30")).status).toBe(400);
  });

  it("평년의 2월 29일은 400 (2026년은 윤년이 아니다)", async () => {
    expect((await get("/2026-02-29")).status).toBe(400);
  });

  it("윤년의 2월 29일은 달력상 유효 - 드릴이 없으면 404 (400이 아님)", async () => {
    const res = await get("/2028-02-29");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("DRILL_NOT_FOUND");
  });
});

describe("POST /api/admin/drill/:date/turn", () => {
  it("텍스트 프레임에는 꼬리가 없고 finish 프레임에 판정이 실린다 (AC8, AC9)", async () => {
    await seedPending();
    await enter();

    mockClaude(["멱등성이 ", "뭔가요?"]);
    const first = await frames(await post(`/${DATE}/turn`, { content: "시작" }));
    expect(textOf(first)).toBe("멱등성이 뭔가요?");
    expect(first.at(-1)).toEqual({
      type: "finish",
      finishReason: "stop",
      turn: 1,
      selfReport: null,
      modelVerdict: null,
      done: false,
    });
    expect(await stuckKeys()).toEqual([]);

    // 꼬리를 "<se" / "lf ..." 로 쪼개 조각 경계에서도 새지 않는지 본다
    mockClaude(["왜 그렇죠?\n<se", TAIL_2.slice(3, 40), TAIL_2.slice(40)]);
    const second = await frames(await post(`/${DATE}/turn`, { content: "모르겠어요" }));
    const text = textOf(second);
    for (const tag of ["<self", "<verdict", "<reason", "<done", "<se"]) {
      expect(text).not.toContain(tag);
    }
    expect(text.trim()).toBe("왜 그렇죠?");
    expect(second.at(-1)).toMatchObject({
      type: "finish",
      turn: 2,
      selfReport: "stuck",
      modelVerdict: "insufficient",
      done: false,
    });
    expect(await stuckKeys()).toEqual([`stuck:${OWNER}:${DATE}:02`]);

    // 다시 들어오면 이력에서도 꼬리가 벗겨져 있다
    const again = await enter();
    const assistant = again.messages.filter((m) => m.role === "assistant").map((m) => m.content);
    expect(assistant).toEqual(["멱등성이 뭔가요?", "왜 그렇죠?"]);
  });

  it("<done/>이면 done:true이고 다음 턴은 409 DRILL_NOT_OPEN (AC11)", async () => {
    await seedPending();
    await enter();
    mockClaude(["첫 질문"]);
    await frames(await post(`/${DATE}/turn`, { content: "시작" }));

    mockClaude([`마무리입니다.\n${TAIL_2}<done/>`]);
    const last = await frames(await post(`/${DATE}/turn`, { content: "답" }));
    expect(last.at(-1)).toMatchObject({ done: true });

    const res = await post(`/${DATE}/turn`, { content: "또 답" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "DRILL_NOT_OPEN" });
  });

  it("꼬리가 본문 중간에 와도 화면에 새지 않고 판정이 기록된다 (2026-09-28 첫 실측)", async () => {
    await seedPending();
    await enter();
    mockClaude(["첫 질문"]);
    await frames(await post(`/${DATE}/turn`, { content: "시작" }));

    // 질문, 꼬리, 마무리 문단 순서. 꼬리를 조각 경계에 걸리게 쪼갠다
    const reply = `그 키를 그대로 두면요?\n\n${TAIL_2}<done/>\n\n오늘 다룬 핵심은 원자성이었습니다.`;
    const cut = reply.indexOf("<verdict");
    mockClaude([reply.slice(0, cut), reply.slice(cut)]);
    const fs = await frames(await post(`/${DATE}/turn`, { content: "답" }));

    const text = textOf(fs);
    for (const tag of ["<self", "<verdict", "<reason", "<done"]) expect(text).not.toContain(tag);
    expect(text).toContain("그 키를 그대로 두면요?");
    expect(text).toContain("오늘 다룬 핵심은 원자성이었습니다.");
    expect(fs.at(-1)).toMatchObject({ selfReport: "stuck", modelVerdict: "insufficient", done: true });
    const [record] = await kvDrillStore(env.DRILLS).listStuck(OWNER, "2026-09");
    expect(record.modelVerdict).toBe("insufficient");
  });

  it("모델 호출이 실패하면 502, 기록 없음, 카운터 불변 (AC12)", async () => {
    await seedPending();
    await enter();
    mockClaude(["첫 질문"]);
    await frames(await post(`/${DATE}/turn`, { content: "시작" }));
    const before = (await env.COUNTERS.list()).keys.map((k) => k.name);

    mockClaudeFailure();
    const res = await post(`/${DATE}/turn`, { content: "답" });

    expect(res.status).toBe(502);
    expect(await stuckKeys()).toEqual([]);
    expect((await env.COUNTERS.list()).keys.map((k) => k.name)).toEqual(before);
  });

  it("세션이 사라진 open 드릴은 404 SESSION_NOT_FOUND (E5)", async () => {
    await seedPending({ status: "open", sessionId: "gone", openedAt: new Date().toISOString() });
    const res = await post(`/${DATE}/turn`, { content: "답" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "SESSION_NOT_FOUND" });
  });

  it("월이 범위를 벗어나면 400, 유스케이스(모델 호출)에 닿지 않는다", async () => {
    const res = await post("/2026-13-01/turn", { content: "x" });
    expect(res.status).toBe(400);
  });

  it("2월 30일은 400, 유스케이스(모델 호출)에 닿지 않는다", async () => {
    const res = await post("/2026-02-30/turn", { content: "x" });
    expect(res.status).toBe(400);
  });

  it.each(["   ", "\n\t"])("공백만 있는 content=%j 는 400 VALIDATION_ERROR", async (content) => {
    await seedPending();
    await enter();

    const res = await post(`/${DATE}/turn`, { content });

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it.each([42, { a: 1 }, [1, 2], null, true])(
    "content=%j (문자열이 아님) 는 400 VALIDATION_ERROR",
    async (content) => {
      await seedPending();
      await enter();

      const res = await post(`/${DATE}/turn`, { content });

      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
    },
  );

  it("content가 없으면(missing) 400 VALIDATION_ERROR", async () => {
    await seedPending();
    await enter();

    const res = await post(`/${DATE}/turn`, {});

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("VALIDATION_ERROR");
  });

  it("content가 4,001자(trim)를 넘으면 400 VALIDATION_ERROR", async () => {
    await seedPending();
    await enter();

    const res = await post(`/${DATE}/turn`, { content: "a".repeat(4001) });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("VALIDATION_ERROR");
    expect(body.message).toBe("content는 4000자 이하여야 합니다");
  });

  it("content가 정확히 4,000자(trim)면 턴이 완료된다", async () => {
    await seedPending();
    await enter();

    mockClaude(["멱등성이 ", "뭔가요?"]);
    const fs = await frames(await post(`/${DATE}/turn`, { content: "a".repeat(4000) }));

    expect(textOf(fs)).toBe("멱등성이 뭔가요?");
    expect(fs.at(-1)).toMatchObject({ type: "finish", turn: 1, done: false });
  });
});

describe("POST /api/admin/drill/open", () => {
  it("오늘 기록을 만들고, 두 번째 호출은 created:false", async () => {
    await env.CORPUS.put("posts:a", "본문 a");
    const first = await post("/open");
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ created: true, drill: { status: "pending" } });
    expect(await (await post("/open")).json()).toMatchObject({ created: false });
  });
});

describe("GET /api/admin/drill/export", () => {
  const record = (date: string, turn: number): StuckRecord => ({
    schemaVersion: 1,
    id: `${date}-${turn}`,
    keyId: OWNER,
    date,
    postSlug: "a",
    turn,
    question: "q",
    answer: "a",
    selfReport: "stuck",
    modelVerdict: "wrong",
    modelReason: null,
    createdAt: `${date}T00:00:00Z`,
  });

  it("달의 기록을 (date, turn) 순으로 첨부 파일로 준다 (AC16)", async () => {
    const store = kvDrillStore(env.DRILLS);
    await store.saveStuck(record("2026-09-02", 3));
    await store.saveStuck(record("2026-09-02", 2));
    await store.saveStuck(record("2026-09-01", 4));
    await store.saveStuck(record("2026-10-01", 2));

    const res = await get("/export?month=202609");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="drill-202609.json"');
    const body = (await res.json()) as StuckRecord[];
    expect(body.map((r) => [r.date, r.turn])).toEqual([
      ["2026-09-01", 4],
      ["2026-09-02", 2],
      ["2026-09-02", 3],
    ]);
  });

  it("빈 달은 [] (E14), 형식이 틀리면 400", async () => {
    const empty = await get("/export?month=202601");
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);
    expect((await get("/export?month=2026-9")).status).toBe(400);
  });

  it("월이 13 이상이면 400", async () => {
    expect((await get("/export?month=202613")).status).toBe(400);
  });

  it("월이 00이면 400", async () => {
    expect((await get("/export?month=202600")).status).toBe(400);
  });
});

describe("owner 전용 (AC13, E12)", () => {
  const calls = [
    () => ["/open", "POST"],
    () => [`/${DATE}`, "GET"],
    () => [`/${DATE}/turn`, "POST"],
    () => ["/export?month=202609", "GET"],
  ] as const;

  const hit = (path: string, method: string, cookie?: string) =>
    SELF.fetch(`${BASE}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: method === "POST" ? JSON.stringify({ content: "x" }) : undefined,
    });

  it("owner 요청은 DRILLS를 읽는다 (아래 스파이가 실제로 걸리는지 확인)", async () => {
    await seedPending();
    const getSpy = vi.spyOn(env.DRILLS, "get");
    await get(`/${DATE}`);
    expect(getSpy).toHaveBeenCalled();
    getSpy.mockRestore();
  });

  it("reviewer는 403, 쿠키 없음은 401, 두 경우 모두 DRILLS를 읽지 않는다", async () => {
    await seedPending();
    const getSpy = vi.spyOn(env.DRILLS, "get");
    const listSpy = vi.spyOn(env.DRILLS, "list");

    for (const call of calls) {
      const [path, method] = call();
      expect((await hit(path, method, reviewerCookie)).status).toBe(403);
      expect((await hit(path, method)).status).toBe(401);
    }

    expect(getSpy).not.toHaveBeenCalled();
    expect(listSpy).not.toHaveBeenCalled();
    getSpy.mockRestore();
    listSpy.mockRestore();
  });
});
