import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  AccessVerifier,
  BudgetLedger,
  CorpusReader,
  DrillSelector,
  DrillStore,
  InviteTokenReader,
  KeyStore,
  Notifier,
  SessionStore,
  UsageCounter,
} from "../src/application/ports";
import type { KeyRecord } from "../src/domain/access/KeyRecord";
import type { Session } from "../src/domain/interview/Session";

/**
 * 로컬 연습용 어댑터들. KV 대신 프로세스 메모리를 쓴다 — 서버를 끄면 이력이 사라진다.
 * 연습 기록을 남기고 싶어지면 그때 파일 저장으로 바꾼다(9단계 practices 페이지와 함께).
 */

export const OWNER_KEY = "owner:local";

/**
 * **owner 레코드 하나만 존재한다.** reviewer를 만들 수단이 아예 없으므로
 * "로컬은 owner 전용"이 설정이 아니라 구조다 — 실수로 풀 스위치가 없다.
 */
export function localKeyStore(): KeyStore {
  const owner: KeyRecord = { role: "owner", key: OWNER_KEY, tier: "sonnet" };
  return {
    find: async (key) => (key === OWNER_KEY ? owner : null),
    save: async () => {
      throw new Error("로컬 KeyStore는 읽기 전용이다 — 초대 발급은 프로덕션 경로다");
    },
  };
}

export function memorySessionStore(): SessionStore {
  const sessions = new Map<string, Session>();
  return {
    find: async (id) => sessions.get(id) ?? null,
    save: async (s) => void sessions.set(s.sessionId, s),
  };
}

/** owner는 계량하지 않으므로 실제로 불리지 않는다. 계약을 만족시키기 위한 최소 구현이다 */
export function memoryUsageCounter(): UsageCounter {
  // 워커와 같은 형태를 쓴다 — 영수증 하나가 턴 하나다. 개수를 세면 환불이 그냥 삭제다.
  const tallies = new Set<string>();
  const prefix = (key: string) => `turn:${key}:`;
  return {
    read: async (key) => ({
      total: [...tallies].filter((name) => name.startsWith(prefix(key))).length,
    }),
    consume: async (key) => {
      const receipt = `${prefix(key)}${crypto.randomUUID()}`;
      tallies.add(receipt);
      return receipt;
    },
    release: async (receipt) => void tallies.delete(receipt),
  };
}

/**
 * 로컬은 API 과금이 0이다(개인 구독). 전역 월 예산(ADR-024)은 API 지출을 세는 장치이므로
 * 여기서는 항상 0을 보고한다 — 상한을 우회하는 게 아니라, 셀 지출이 없다는 사실의 표현이다.
 */
export function zeroBudgetLedger(): BudgetLedger {
  return { spent: async () => 0, accrue: async () => {} };
}

/**
 * KV 업로드(upload-corpus.mjs) 없이 원본에서 직접 읽는다. **그 스크립트와 같은 출처를
 * 같은 규칙으로** 읽어야 로컬과 프로덕션의 면접관이 같은 것을 안다 —
 * 페르소나는 레포 루트 `SOUL.md`, 글은 `.velite/posts.json`의 published만.
 * SSOT는 upload-corpus.mjs이며, 그쪽이 바뀌면 여기도 따라 고친다.
 */
export function fileCorpusReader(repoRoot: string): CorpusReader {
  const published = async () => {
    const raw = await readFile(path.join(repoRoot, ".velite", "posts.json"), "utf8").catch(
      () => null,
    );
    if (!raw) {
      console.warn("[corpus] .velite/posts.json이 없습니다 — 글 없이 진행합니다 (npm run build)");
      return [];
    }
    const posts = JSON.parse(raw) as { status?: string; slug?: string; raw?: string }[];
    return posts.filter((p) => p.status === "published");
  };
  return {
    persona: () => readFile(path.join(repoRoot, "SOUL.md"), "utf8"),
    publishedPosts: async () => (await published()).map((p) => p.raw ?? ""),
    // upload-corpus.mjs가 posts:{slug}로 올리는 것과 같은 슬러그다
    publishedSlugs: async () =>
      (await published())
        .map((p) => p.slug)
        .filter((s): s is string => typeof s === "string")
        .sort(),
    post: async (slug) => (await published()).find((p) => p.slug === slug)?.raw ?? null,
  };
}

/**
 * 로컬에는 Cloudflare Access도 초대 토큰도 없다. 두 포트 모두 항상 실패시킨다 —
 * "로컬이니 통과시킨다"는 어댑터를 만들면 그것이 프로덕션 컨테이너에 잘못 꽂히는 날
 * 인증이 통째로 뚫린다. 실패만 하는 어댑터는 그 사고를 낼 수 없다.
 */
export const denyingAccessVerifier: AccessVerifier = { verify: async () => null };
export const denyingInviteReader: InviteTokenReader = { read: async () => null };

/**
 * 로컬 런타임은 오늘의 질문을 돌리지 않는다(상위 Spec Scope, "지금은 필요 없음").
 * 호출되면 실패한다. 조용히 비어 있는 척하면 로컬에서 기록이 사라진 것처럼 보인다.
 */
const DRILL_UNSUPPORTED = "로컬 런타임은 오늘의 질문을 지원하지 않는다";
const unsupported = async (): Promise<never> => {
  throw new Error(DRILL_UNSUPPORTED);
};
export const unsupportedDrillStore: DrillStore = {
  findDrill: unsupported,
  saveDrill: unsupported,
  saveStuck: unsupported,
  listStuck: unsupported,
  findCursor: unsupported,
  saveCursor: unsupported,
};
export const unsupportedDrillSelector: DrillSelector = { pick: unsupported };
export const unsupportedNotifier: Notifier = { notify: unsupported };
