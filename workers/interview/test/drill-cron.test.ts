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

async function runCron() {
  const controller = createScheduledController({
    scheduledTime: SCHEDULED,
    cron: "0 22 * * *",
  });
  const ctx = createExecutionContext();
  await worker.scheduled(controller, { ...env, SLACK_DRILL_WEBHOOK_URL: WEBHOOK }, ctx);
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
