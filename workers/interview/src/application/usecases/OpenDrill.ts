import { drillDate, type Drill } from "../../domain/drill/Drill";
import { uuidv7 } from "../../domain/drill/Id";
import { AppError } from "../../errors";
import type { CorpusReader, DrillSelector, DrillStore, Notifier, SessionStore } from "../ports";

export interface OpenDrillInput {
  /** "owner:{email}" */
  keyId: string;
  now: Date;
}

export interface OpenDrillResult {
  drill: Drill;
  created: boolean;
  /** 알림이 나갔는가. 로그는 호출부(cron, 라우트)가 남긴다 */
  notified: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 오늘의 질문을 연다. 날짜당 한 번이다(D6). cron과 수동 open이 같은 날 둘 다 불러도
 * 두 번째는 읽기만 하고 끝난다. 단, 같은 순간에 겹치면 둘 다 "없음"을 볼 수 있다.
 * KV에 조건부 쓰기가 없어서 막을 수 없고, owner 한 명이라 받아들인다.
 *
 * 발행글 확인을 어제 정리보다 먼저 한다. 0편이면 아무것도 쓰지 않아야 한다(E9).
 */
export async function openDrill(
  deps: {
    drills: DrillStore;
    corpus: CorpusReader;
    selector: DrillSelector;
    notifier: Notifier;
    sessions: SessionStore;
  },
  input: OpenDrillInput,
): Promise<OpenDrillResult> {
  const date = drillDate(input.now);
  const existing = await deps.drills.findDrill(input.keyId, date);
  if (existing) return { drill: existing, created: false, notified: false };

  const published = await deps.corpus.publishedSlugs();
  if (published.length === 0) {
    throw new AppError("CORPUS_READ_ERROR", 500, "발행된 글이 없습니다");
  }

  // Asia/Seoul에는 서머타임이 없어 24시간 전이 곧 어제다
  await settle(deps, input.keyId, drillDate(new Date(input.now.getTime() - DAY_MS)));

  const cursor = (await deps.drills.findCursor(input.keyId)) ?? { lastSlug: null };
  const slug = await deps.selector.pick(published, cursor);
  if (slug === null) {
    throw new AppError("CORPUS_READ_ERROR", 500, "발행된 글이 없습니다");
  }
  await deps.drills.saveCursor(input.keyId, { lastSlug: slug });

  const drill: Drill = {
    schemaVersion: 1,
    id: uuidv7(input.now.getTime(), crypto.getRandomValues(new Uint8Array(10))),
    keyId: input.keyId,
    date,
    postSlug: slug,
    status: "pending",
    sessionId: null,
    openedAt: null,
    closedAt: null,
  };
  await deps.drills.saveDrill(drill);

  // 알림 실패는 삼킨다. 기록은 이미 남았고 owner가 직접 열 수 있다(E2).
  // 제목 대신 slug를 쓴다. post.raw에는 # 제목이 없다(C6).
  // 링크는 면접 화면의 ?q= 로 간다(ADR-045 결정 1). 오늘의 질문은 따로 id 를 두지 않아
  // 자연키인 날짜가 그 자리에 들어간다. 예전에 나간 /today?d= 링크는 워커가 넘겨준다
  let notified = true;
  try {
    await deps.notifier.notify({
      text: `오늘의 질문: ${slug}\nhttps://blog.chan99k.dev/interview?q=${date}`,
    });
  } catch {
    notified = false;
  }
  return { drill, created: true, notified };
}

/**
 * 어제 기록의 끝맺음을 적는다(D7). 만료 감시자를 따로 두지 않고 다음 날 open이 한다.
 * 세션이 살아 있는 open은 자정을 넘겨 답하는 중이라 건드리지 않는다(E13).
 */
async function settle(
  deps: { drills: DrillStore; sessions: SessionStore },
  keyId: string,
  date: string,
): Promise<void> {
  const drill = await deps.drills.findDrill(keyId, date);
  if (!drill) return;
  if (drill.status === "pending") {
    await deps.drills.saveDrill({ ...drill, status: "missed" });
    return;
  }
  if (drill.status === "open") {
    const live = drill.sessionId ? await deps.sessions.find(drill.sessionId) : null;
    if (!live) await deps.drills.saveDrill({ ...drill, status: "abandoned" });
  }
}
