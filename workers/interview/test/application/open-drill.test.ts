import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import type { Notifier } from "../../src/application/ports";
import { openDrill } from "../../src/application/usecases/OpenDrill";
import type { Drill } from "../../src/domain/drill/Drill";
import { newSession } from "../../src/domain/interview/Session";
import { AppError } from "../../src/errors";
import { cyclicDrillSelector } from "../../src/infrastructure/drill/CyclicDrillSelector";
import { kvCorpusReader } from "../../src/infrastructure/kv/KvCorpusReader";
import { kvDrillStore } from "../../src/infrastructure/kv/KvDrillStore";
import { kvSessionStore } from "../../src/infrastructure/kv/KvSessionStore";

const KEY = "owner:x";
// 2026-09-28 07:00 KST. 어제는 2026-09-27
const NOW = new Date("2026-09-27T22:00:00Z");
const TODAY = "2026-09-28";
const YESTERDAY = "2026-09-27";

/** Slack만 외부 경계라 가짜로 바꾼다. 보낸 문장을 기록한다 */
function recordingNotifier(fail = false): Notifier & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    notify: async ({ text }) => {
      sent.push(text);
      if (fail) throw new Error("slack notify failed: 500");
    },
  };
}

function depsWith(notifier: Notifier) {
  return {
    drills: kvDrillStore(env.DRILLS),
    corpus: kvCorpusReader(env.CORPUS),
    selector: cyclicDrillSelector(),
    sessions: kvSessionStore(env.SESSIONS),
    notifier,
  };
}

const drill = (over: Partial<Drill>): Drill => ({
  schemaVersion: 1,
  id: "01900000-0000-7000-8000-000000000000",
  keyId: KEY,
  date: YESTERDAY,
  postSlug: "a",
  status: "pending",
  sessionId: null,
  openedAt: null,
  closedAt: null,
  ...over,
});

async function seedPosts(...slugs: string[]) {
  for (const s of slugs) await env.CORPUS.put(`posts:${s}`, `본문 ${s}`);
}

describe("OpenDrill", () => {
  it("오늘 기록이 없으면 pending으로 저장하고 커서를 옮기고 알림을 한 번 보낸다", async () => {
    await seedPosts("a", "b", "c");
    await env.DRILLS.put(`cursor:${KEY}`, JSON.stringify({ lastSlug: "a" }));
    const notifier = recordingNotifier();

    const result = await openDrill(depsWith(notifier), { keyId: KEY, now: NOW });

    expect(result.created).toBe(true);
    expect(result.notified).toBe(true);
    expect(result.drill).toMatchObject({
      keyId: KEY,
      date: TODAY,
      postSlug: "b",
      status: "pending",
      sessionId: null,
      openedAt: null,
      closedAt: null,
    });
    expect(result.drill.id[14]).toBe("7");
    expect(await kvDrillStore(env.DRILLS).findDrill(KEY, TODAY)).toEqual(result.drill);
    expect(await kvDrillStore(env.DRILLS).findCursor(KEY)).toEqual({ lastSlug: "b" });
    expect(notifier.sent).toEqual([
      `오늘의 질문: b\nhttps://blog.chan99k.dev/interview?q=${TODAY}`,
    ]);
  });

  it("커서가 없으면 첫 글을 고른다", async () => {
    await seedPosts("a", "b");
    const result = await openDrill(depsWith(recordingNotifier()), { keyId: KEY, now: NOW });
    expect(result.drill.postSlug).toBe("a");
  });

  it("오늘 기록이 이미 있으면 아무것도 쓰지 않고 알림도 보내지 않는다", async () => {
    await seedPosts("a", "b");
    const existing = drill({ date: TODAY, postSlug: "a" });
    await kvDrillStore(env.DRILLS).saveDrill(existing);
    const notifier = recordingNotifier();

    const result = await openDrill(depsWith(notifier), { keyId: KEY, now: NOW });

    expect(result).toEqual({ drill: existing, created: false, notified: false });
    expect(notifier.sent).toEqual([]);
    expect(await kvDrillStore(env.DRILLS).findCursor(KEY)).toBeNull();
  });

  it("어제 pending은 missed가 된다", async () => {
    await seedPosts("a");
    await kvDrillStore(env.DRILLS).saveDrill(drill({ status: "pending" }));
    await openDrill(depsWith(recordingNotifier()), { keyId: KEY, now: NOW });
    expect((await kvDrillStore(env.DRILLS).findDrill(KEY, YESTERDAY))?.status).toBe("missed");
  });

  it("어제 open인데 세션이 사라졌으면 abandoned가 된다", async () => {
    await seedPosts("a");
    await kvDrillStore(env.DRILLS).saveDrill(drill({ status: "open", sessionId: "gone" }));
    await openDrill(depsWith(recordingNotifier()), { keyId: KEY, now: NOW });
    expect((await kvDrillStore(env.DRILLS).findDrill(KEY, YESTERDAY))?.status).toBe("abandoned");
  });

  it("어제 open이고 세션이 살아 있으면 그대로 둔다 (자정을 넘긴 답변, E13)", async () => {
    await seedPosts("a");
    await kvSessionStore(env.SESSIONS).save(newSession("live", KEY, NOW.toISOString()));
    const open = drill({ status: "open", sessionId: "live" });
    await kvDrillStore(env.DRILLS).saveDrill(open);
    await openDrill(depsWith(recordingNotifier()), { keyId: KEY, now: NOW });
    expect(await kvDrillStore(env.DRILLS).findDrill(KEY, YESTERDAY)).toEqual(open);
  });

  it("어제 closed는 그대로 둔다", async () => {
    await seedPosts("a");
    const closed = drill({ status: "closed", sessionId: "s", closedAt: "2026-09-27T00:10:00Z" });
    await kvDrillStore(env.DRILLS).saveDrill(closed);
    await openDrill(depsWith(recordingNotifier()), { keyId: KEY, now: NOW });
    expect(await kvDrillStore(env.DRILLS).findDrill(KEY, YESTERDAY)).toEqual(closed);
  });

  it("알림이 실패해도 pending으로 저장하고 notified:false를 돌려준다", async () => {
    await seedPosts("a");
    const result = await openDrill(depsWith(recordingNotifier(true)), { keyId: KEY, now: NOW });
    expect(result.created).toBe(true);
    expect(result.notified).toBe(false);
    expect((await kvDrillStore(env.DRILLS).findDrill(KEY, TODAY))?.status).toBe("pending");
  });

  it("발행글이 0편이면 CORPUS_READ_ERROR를 던지고 아무것도 쓰지 않는다", async () => {
    const pending = drill({ status: "pending" });
    await kvDrillStore(env.DRILLS).saveDrill(pending);
    const notifier = recordingNotifier();

    const err = await openDrill(depsWith(notifier), { keyId: KEY, now: NOW }).catch((e) => e);

    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "CORPUS_READ_ERROR", status: 500 });
    expect(await kvDrillStore(env.DRILLS).findDrill(KEY, YESTERDAY)).toEqual(pending);
    expect(await kvDrillStore(env.DRILLS).findDrill(KEY, TODAY)).toBeNull();
    expect(await kvDrillStore(env.DRILLS).findCursor(KEY)).toBeNull();
    expect(notifier.sent).toEqual([]);
  });
});
