import {
  createExecutionContext,
  createScheduledController,
  env,
  fetchMock,
  waitOnExecutionContext,
} from "cloudflare:test";
import { describe, it, expect, beforeAll, vi } from "vitest";
import worker from "../src/index";
import { kvDrillStore } from "../src/infrastructure/kv/KvDrillStore";

const WEBHOOK = "https://hooks.slack.com/services/T000/B000/secret";
// 2026-09-28 07:00 KST
const SCHEDULED = new Date("2026-09-27T22:00:00Z");

beforeAll(() => {
  fetchMock.activate();
  fetchMock.disableNetConnect();
});

async function runCron(over: Partial<typeof env> = {}) {
  const controller = createScheduledController({
    scheduledTime: SCHEDULED,
    cron: "0 22 * * *",
  });
  const ctx = createExecutionContext();
  await worker.scheduled(controller, { ...env, SLACK_DRILL_WEBHOOK_URL: WEBHOOK, ...over }, ctx);
  await waitOnExecutionContext(ctx);
}

describe("scheduled()", () => {
  it("오늘의 질문을 열고 알림을 한 번 보낸다. 두 번째 실행은 알림을 보내지 않는다", async () => {
    await env.CORPUS.put("posts:a", "본문 a");
    fetchMock
      .get("https://hooks.slack.com")
      .intercept({ path: "/services/T000/B000/secret", method: "POST" })
      .reply(200, "ok");
    const log = vi.spyOn(console, "log");

    await runCron();

    const drill = await kvDrillStore(env.DRILLS).findDrill(
      `owner:${env.OWNER_EMAIL.toLowerCase()}`,
      "2026-09-28",
    );
    expect(drill).toMatchObject({ status: "pending", postSlug: "a" });
    fetchMock.assertNoPendingInterceptors();

    // 가로챌 준비가 없으니 알림을 보내려 했다면 notified=true가 될 수 없다
    await runCron();

    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines).toEqual([
      "[drill] cron date=2026-09-28 post=a created=true notified=true",
      "[drill] cron date=2026-09-28 post=a created=false notified=false",
    ]);
    // 웹훅 URL은 로그에 남지 않는다
    expect(lines.join("\n")).not.toContain("hooks.slack.com");
    log.mockRestore();
  });
});

describe("scheduled() 가 실패할 때", () => {
  it("오류의 종류만 로그에 남긴다. 문구에 든 키와 주체의 주소는 남지 않는다", async () => {
    const email = env.OWNER_EMAIL.toLowerCase();
    // 어떤 메서드를 불러도 키와 주소가 든 문구로 던지는 DRILLS
    const failing = new Proxy(env.DRILLS, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return () => Promise.reject(new TypeError(`KV GET failed: 503 drill:owner:${email}:2026-09-28\n둘째 줄`));
      },
    }) as KVNamespace;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await runCron({ DRILLS: failing });
      const lines = error.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[drill] cron failed kind=TypeError"]);
      expect(lines.join("\n").toLowerCase()).not.toContain(email);
    } finally {
      error.mockRestore();
    }
  });

  it("발행된 글이 없어 열지 못하면 AppError 의 code 를 남긴다. 저장소의 실패와 가를 수 있다", async () => {
    const { keys } = await env.CORPUS.list({ prefix: "posts:" });
    await Promise.all(keys.map((k) => env.CORPUS.delete(k.name)));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await runCron();
      const lines = error.mock.calls.map((c) => c.map(String).join(" "));
      expect(lines).toEqual(["[drill] cron failed kind=AppError code=CORPUS_READ_ERROR"]);
    } finally {
      error.mockRestore();
    }
  });

  it("성공 로그를 남기다 던져도 잡혀서 한 줄로 남는다", async () => {
    await env.CORPUS.put("posts:a", "본문 a");
    fetchMock
      .get("https://hooks.slack.com")
      .intercept({ path: "/services/T000/B000/secret", method: "POST" })
      .reply(200, "ok");
    const log = vi.spyOn(console, "log").mockImplementation(() => {
      throw new RangeError("log sink failed");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await runCron();
      expect(error.mock.calls.map((c) => c.map(String).join(" "))).toEqual([
        "[drill] cron log failed kind=RangeError",
      ]);
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  });
});

