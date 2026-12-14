import { appendFile, mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  AccessVerifier,
  BudgetLedger,
  CorpusReader,
  DrillSelector,
  DrillStore,
  ExpressionStore,
  FaqDraftStore,
  InviteTokenReader,
  KeyStore,
  Notifier,
  PostEventLog,
  PostRecord,
  PostStore,
  SessionStore,
} from "../src/application/ports";
import type { InviteLinks } from "../src/application/usecases/InviteLinks";
import type { KeyRecord } from "../src/domain/access/KeyRecord";
import type { Expression } from "../src/domain/interview/Expression";
import type { Session } from "../src/domain/interview/Session";
import type { PostEvent } from "../src/domain/post/PostLifecycle";
import { readExpressionFile, withStatus } from "./expressionFile";
import { parseFrontmatter, serializeFrontmatter } from "./frontmatter";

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
  const owner: KeyRecord = { role: "owner", key: OWNER_KEY };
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
    remove: async (id) => void sessions.delete(id),
  };
}

/**
 * 로컬에는 초대 링크가 없다(localKeyStore 에 owner 레코드뿐이고 초대 토큰은 늘 거절된다). 초대 링크 module 은 불리지 않는다.
 * 계약을 만족시키기 위한 최소 구현이고, 불리면 던진다
 */
export const unsupportedInviteLinks: InviteLinks = {
  find: async () => null,
  visit: unsupportedInvite,
  consent: unsupportedInvite,
  revoke: unsupportedInvite,
  erase: unsupportedInvite,
  remove: unsupportedInvite,
  list: async () => [],
  countTurn: unsupportedInvite,
  refundTurn: unsupportedInvite,
};

async function unsupportedInvite(): Promise<never> {
  throw new Error("로컬 연습 런타임에는 초대 링크가 없다");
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
  // 기록 화면의 "오늘의 질문 기록"이 부른다. 로컬에는 오늘의 질문이 없으니 기록도 없다.
  // 던지면 기록 화면이 통째로 실패해 보여서, 이 메서드만 빈 목록을 돌려준다
  listAllStuck: async () => [],
  findCursor: unsupported,
  saveCursor: unsupported,
};
export const unsupportedDrillSelector: DrillSelector = { pick: unsupported };
export const unsupportedNotifier: Notifier = { notify: unsupported };

const POST_EXTENSIONS = [".mdx", ".md"];

/** category 디렉터리 하나에서 slug.md(x)를 찾는다. 없으면 null */
async function findPostFile(postsRoot: string, category: string, slug: string): Promise<string | null> {
  for (const ext of POST_EXTENSIONS) {
    const p = path.join(postsRoot, category, `${slug}${ext}`);
    try {
      await readFile(p, "utf8");
      return p;
    } catch {
      continue;
    }
  }
  return null;
}

async function readPostFile(filePath: string, category: string): Promise<PostRecord> {
  const raw = await readFile(filePath, "utf8");
  const { frontmatter, body } = parseFrontmatter(raw);
  const slug = path.basename(filePath).replace(/\.(mdx?|md)$/, "");
  return { slug, category, frontmatter: frontmatter as PostRecord["frontmatter"], body };
}

/**
 * `content/posts/{category}/{slug}.md(x)` 파일 저장소. frontmatter만 다시 쓰고
 * 본문 바이트는 읽은 그대로 돌려 쓴다 - PostStore.save는 record.body를 그대로 받아
 * serializeFrontmatter에 넘기므로, 호출부가 body를 바꾸지 않는 한 바이트가 보존된다.
 */
export function filePostStore(repoRoot: string): PostStore {
  const postsRoot = path.join(repoRoot, "content", "posts");

  async function listCategories(): Promise<string[]> {
    const entries = await readdir(postsRoot, { withFileTypes: true }).catch(() => []);
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  }

  return {
    list: async () => {
      const records: PostRecord[] = [];
      for (const category of await listCategories()) {
        const dir = path.join(postsRoot, category);
        const files = await readdir(dir).catch(() => []);
        for (const file of files) {
          if (!POST_EXTENSIONS.some((ext) => file.endsWith(ext))) continue;
          records.push(await readPostFile(path.join(dir, file), category));
        }
      }
      return records;
    },

    find: async (slug) => {
      for (const category of await listCategories()) {
        const found = await findPostFile(postsRoot, category, slug);
        if (found) return readPostFile(found, category);
      }
      return null;
    },

    save: async (record) => {
      let existingPath: string | null = null;
      for (const category of await listCategories()) {
        existingPath = await findPostFile(postsRoot, category, record.slug);
        if (existingPath) break;
      }
      const ext = existingPath ? path.extname(existingPath) : ".md";
      const targetDir = path.join(postsRoot, record.category);
      const targetPath = path.join(targetDir, `${record.slug}${ext}`);

      await mkdir(targetDir, { recursive: true });
      await writeFile(targetPath, serializeFrontmatter(record.frontmatter, record.body), "utf8");
      // category가 바뀌어 경로가 옮겨진 경우에만 옛 파일을 지운다(이동).
      if (existingPath && existingPath !== targetPath) await unlink(existingPath);
    },
  };
}

/**
 * 승인한 표현 파일(C9K-467). `content/expressions/*.md` 를 읽고 status 줄만 바꾼다. 파일을 만들거나
 * 지우지 않는다. 쓰는 대상은 그 디렉터리를 읽어 찾은 파일뿐이라, 요청의 값으로 경로를 만들지 않는다.
 * 읽지 못하는 파일은 목록에서 뺀다. velite 빌드(--strict)가 그 파일을 따로 막는다.
 */
export function fileExpressionStore(repoRoot: string): ExpressionStore {
  const dir = path.join(repoRoot, "content", "expressions");

  async function readAll(): Promise<{ file: string; raw: string; expression: Expression | null }[]> {
    const names = await readdir(dir).catch(() => [] as string[]);
    const out = [];
    for (const name of names.filter((n) => n.endsWith(".md")).sort()) {
      const file = path.join(dir, name);
      const raw = await readFile(file, "utf8");
      out.push({ file, raw, expression: readExpressionFile(raw) });
    }
    return out;
  }

  return {
    list: async () => {
      const all = await readAll();
      // 읽지 못한 파일은 목록에서 빠진다. 조용히 빠지지 않게 수와 이름을 남긴다(C9K-469 L-d)
      const unreadable = all.filter((f) => !f.expression).map((f) => path.basename(f.file));
      if (unreadable.length > 0) {
        console.warn(`[expressions] 읽지 못한 표현 파일 ${unreadable.length}개를 목록에서 뺐습니다: ${unreadable.join(", ")}`);
      }
      return all.flatMap((f) => (f.expression ? [f.expression] : []));
    },
    // 같은 ref 의 파일이 둘이면 published 를 먼저 돌려준다. 이름순 앞의 draft 를 돌려주면 승인 취소가 "이미 draft"로
    // 끝나 setStatus 를 부르지 않고, 뒤의 published 파일이 공개된 채 남는다(C9K-469 L-c)
    find: async (ref) => {
      const matches = (await readAll()).flatMap((f) => (f.expression?.ref === ref ? [f.expression] : []));
      return matches.find((e) => e.status === "published") ?? matches[0] ?? null;
    },
    setStatus: async (ref, status) => {
      // ref 는 파일 하나에만 있어야 한다. 손으로 복사해 둘이 됐으면 둘 다 바꾼다. 하나라도 published 로 남으면 공개된다
      const targets = (await readAll()).filter((f) => f.expression?.ref === ref);
      const writes = targets.map((f) => ({ f, next: withStatus(f.raw, status) }));
      // 읽은 파일을 고쳐 쓰지 못하면 조용히 넘기지 않는다. 넘기면 응답은 바뀌었다고 하는데 파일은 그대로다(PR #61 리뷰 중간 1).
      // 하나라도 못 쓰면 아무것도 쓰지 않고 500 으로 올린다
      const stuck = writes.filter((w) => w.next === null).map((w) => path.basename(w.f.file));
      if (stuck.length > 0) throw new Error(`표현 파일의 status 를 고쳐 쓰지 못했습니다: ${stuck.join(", ")}`);
      for (const { f, next } of writes) {
        if (next !== null && next !== f.raw) await writeFile(f.file, next, "utf8");
      }
    },
  };
}

/**
 * 새 FAQ 파일 저장소 (C9K-436). `content/faq/<slug>.md` 를 만들기만 한다. 같은 이름의 파일이 있으면
 * 덮어쓰지 않고 false 다(`wx` 로 열어 확인과 쓰기 사이의 경쟁도 없다). slug 의 모양은 도메인(FaqDraft.ts)이 이미 보았지만,
 * 경로가 content/faq 를 벗어나지 않는지 여기서 한 번 더 본다
 */
export function fileFaqDraftStore(repoRoot: string): FaqDraftStore {
  const dir = path.join(repoRoot, "content", "faq");
  return {
    create: async (slug, body) => {
      const file = path.join(dir, `${slug}.md`);
      if (path.dirname(file) !== dir) throw new Error(`FAQ 파일 경로가 content/faq 를 벗어납니다: ${slug}`);
      await mkdir(dir, { recursive: true });
      try {
        await writeFile(file, body, { encoding: "utf8", flag: "wx" });
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw e;
      }
    },
  };
}

/**
 * 포스트 생애주기 이벤트 로그. `content/.events/{slug}.jsonl`에 한 줄 = 한 이벤트로
 * 쌓는다. **append만 한다** - 기존 줄을 다시 쓰는 메서드를 이 어댑터에 두지 않는다
 * (사용자 결정: append-only). velite 패턴(`posts/**\/*.{md,mdx}`, root: content)은
 * 이 숨김 폴더를 보지 않는다 - glob이 다른 디렉터리를 매칭하지 않을 뿐 별도 ignore
 * 설정이 필요하지 않다.
 */
export function jsonlPostEventLog(repoRoot: string): PostEventLog {
  const eventsRoot = path.join(repoRoot, "content", ".events");
  const fileFor = (slug: string) => path.join(eventsRoot, `${slug}.jsonl`);

  return {
    append: async (slug, event: PostEvent) => {
      await mkdir(eventsRoot, { recursive: true });
      await appendFile(fileFor(slug), `${JSON.stringify(event)}\n`, "utf8");
    },
    read: async (slug) => {
      const raw = await readFile(fileFor(slug), "utf8").catch(() => null);
      if (!raw) return [];
      return raw
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as PostEvent);
    },
  };
}
