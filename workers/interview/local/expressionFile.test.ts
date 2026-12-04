import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unapproveExpression } from "../src/application/usecases/UnapproveExpression";
import type { KeyStore } from "../src/application/ports";
import { fileExpressionStore, OWNER_KEY } from "./adapters";
import { readExpressionFile, withStatus } from "./expressionFile";

const SID = "11111111-1111-4111-8111-111111111111";
// scripts/expressions-plan.mjs 의 expressionFile 이 만드는 모양 그대로다
const fileOf = (candidateId: string, status: string) =>
  `---\nref: "${SID}:${candidateId}"\napprovedAt: 2026-12-03\nstatus: ${status}\n---\n\n덤프로 원인을 찾고 캐시 크기를 줄였습니다.\n`;

describe("readExpressionFile", () => {
  it("내보내기 스크립트가 만든 파일을 읽는다", () => {
    expect(readExpressionFile(fileOf("c1", "published"))).toEqual({
      ref: `${SID}:c1`,
      approvedAt: "2026-12-03",
      status: "published",
      text: "덤프로 원인을 찾고 캐시 크기를 줄였습니다.",
    });
  });

  it("status 가 없으면 velite 처럼 draft 로 읽고, 모르는 값이나 깨진 파일은 null 이다", () => {
    expect(readExpressionFile(fileOf("c1", "published").replace("status: published\n", ""))?.status).toBe("draft");
    expect(readExpressionFile(fileOf("c1", "archived"))).toBeNull();
    expect(readExpressionFile("본문만 있는 파일")).toBeNull();
    expect(readExpressionFile(fileOf("c1", "published").replace(`${SID}:c1`, "../x"))).toBeNull();
  });
});

describe("velite 가 받는 다른 모양 (C9K-469 L-d)", () => {
  const crlf = (raw: string) => raw.replace(/\n/g, "\r\n");
  const expected = { ref: `${SID}:c1`, approvedAt: "2026-12-03", status: "published" };

  it("CRLF 줄바꿈, BOM, 작은따옴표 값을 읽는다", () => {
    const base = fileOf("c1", "published");
    const variants = {
      crlf: crlf(base),
      bom: `\uFEFF${base}`,
      bomCrlf: `\uFEFF${crlf(base)}`,
      single: base.replace(`"${SID}:c1"`, `'${SID}:c1'`),
      quotedDateAndStatus: base.replace("approvedAt: 2026-12-03", "approvedAt: '2026-12-03'").replace("status: published", 'status: "published"'),
    };
    for (const [name, raw] of Object.entries(variants)) {
      expect(readExpressionFile(raw), name).toMatchObject({ ...expected, text: "덤프로 원인을 찾고 캐시 크기를 줄였습니다." });
    }
  });

  it("CRLF 파일의 status 를 바꿀 때 줄바꿈을 CRLF 로 지킨다. BOM 도 남긴다", () => {
    expect(withStatus(crlf(fileOf("c1", "published")), "draft")).toBe(crlf(fileOf("c1", "draft")));
    expect(withStatus(`\uFEFF${crlf(fileOf("c1", "published"))}`, "draft")).toBe(`\uFEFF${crlf(fileOf("c1", "draft"))}`);
    const without = crlf(fileOf("c1", "published").replace("status: published\n", ""));
    const next = withStatus(without, "draft")!;
    expect(next).toBe(crlf(fileOf("c1", "draft")));
    expect(next.replace(/\r\n/g, "")).not.toContain("\n");
  });
});

describe("줄바꿈이 섞인 파일 (PR #61 리뷰 중간 1)", () => {
  // 첫 줄만 CRLF 이고 나머지가 LF 인 파일, 첫 줄이 LF 이고 일부만 CRLF 인 파일
  const mixedA = `---\r\nref: "${SID}:c1"\napprovedAt: 2026-12-03\nstatus: published\n---\n\n본문\n`;
  const mixedB = `---\nref: "${SID}:c1"\r\napprovedAt: 2026-12-03\nstatus: published\r\n---\n\n본문\n`;

  it("읽히는 파일은 고쳐 쓸 수도 있고, 각 줄의 줄바꿈을 지킨다", () => {
    for (const raw of [mixedA, mixedB]) {
      expect(readExpressionFile(raw)?.status).toBe("published");
      const next = withStatus(raw, "draft");
      expect(next).toBe(raw.replace("status: published", "status: draft"));
      expect(readExpressionFile(next!)?.status).toBe("draft");
    }
  });

  it("status 줄이 없으면 닫는 줄 앞에 그 앞 줄의 줄바꿈으로 넣는다", () => {
    const raw = `---\r\nref: "${SID}:c1"\r\napprovedAt: 2026-12-03\n---\n본문\n`;
    expect(withStatus(raw, "draft")).toBe(`---\r\nref: "${SID}:c1"\r\napprovedAt: 2026-12-03\nstatus: draft\n---\n본문\n`);
  });

  it("frontmatter 가 없거나 닫히지 않으면 null 이다", () => {
    expect(withStatus("본문만 있는 파일", "draft")).toBeNull();
    expect(withStatus("---\nref: x\n", "draft")).toBeNull();
  });
});

describe("withStatus", () => {
  it("status 줄만 바꾸고 나머지 바이트는 그대로 둔다", () => {
    expect(withStatus(fileOf("c1", "published"), "draft")).toBe(fileOf("c1", "draft"));
  });

  it("status 줄이 없으면 frontmatter 끝에 넣는다", () => {
    const without = fileOf("c1", "published").replace("status: published\n", "");
    expect(withStatus(without, "draft")).toBe(fileOf("c1", "draft"));
  });

  it("본문에 status: 로 시작하는 줄이 있어도 frontmatter 만 바꾼다", () => {
    const raw = `${fileOf("c1", "published")}status: published\n`;
    expect(withStatus(raw, "draft")).toBe(`${fileOf("c1", "draft")}status: published\n`);
  });
});

describe("fileExpressionStore 와 승인 취소", () => {
  let root: string | null = null;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = null;
  });

  async function repoWith(files: Record<string, string>): Promise<string> {
    root = await mkdtemp(path.join(tmpdir(), "expr-"));
    const dir = path.join(root, "content", "expressions");
    await mkdir(dir, { recursive: true });
    for (const [name, body] of Object.entries(files)) await writeFile(path.join(dir, name), body, "utf8");
    return root;
  }

  const keys: KeyStore = {
    find: async (key) => (key === OWNER_KEY ? { role: "owner", key, tier: "sonnet" } : null),
    save: async () => undefined,
  };

  it("취소 뒤에도 파일이 남아 있고 status 가 draft 다. 다른 파일은 그대로다", async () => {
    const repo = await repoWith({
      [`${SID}-c1.md`]: fileOf("c1", "published"),
      [`${SID}-c2.md`]: fileOf("c2", "published"),
    });
    const expressions = fileExpressionStore(repo);
    const result = await unapproveExpression({ keys, expressions }, { keyId: OWNER_KEY, sessionId: SID, candidateId: "c1" });
    expect(result.status).toBe("draft");

    const dir = path.join(repo, "content", "expressions");
    expect((await readdir(dir)).sort()).toEqual([`${SID}-c1.md`, `${SID}-c2.md`]);
    expect(await readFile(path.join(dir, `${SID}-c1.md`), "utf8")).toBe(fileOf("c1", "draft"));
    expect(await readFile(path.join(dir, `${SID}-c2.md`), "utf8")).toBe(fileOf("c2", "published"));
    expect((await expressions.list()).map((e) => [e.ref, e.status])).toEqual([
      [`${SID}:c1`, "draft"],
      [`${SID}:c2`, "published"],
    ]);
  });

  it("소유자가 아니면 파일을 바꾸지 않는다", async () => {
    const repo = await repoWith({ [`${SID}-c1.md`]: fileOf("c1", "published") });
    const expressions = fileExpressionStore(repo);
    const e = await unapproveExpression({ keys, expressions }, { keyId: "rev:acme", sessionId: SID, candidateId: "c1" }).catch((x) => x);
    expect(e.code).toBe("ACCESS_FORBIDDEN");
    expect(await readFile(path.join(repo, "content", "expressions", `${SID}-c1.md`), "utf8")).toBe(fileOf("c1", "published"));
  });

  it("같은 ref 의 파일이 둘이면 둘 다 draft 로 내린다", async () => {
    const repo = await repoWith({ "a.md": fileOf("c1", "published"), "b.md": fileOf("c1", "published") });
    await fileExpressionStore(repo).setStatus(`${SID}:c1`, "draft");
    const dir = path.join(repo, "content", "expressions");
    expect(await readFile(path.join(dir, "a.md"), "utf8")).toBe(fileOf("c1", "draft"));
    expect(await readFile(path.join(dir, "b.md"), "utf8")).toBe(fileOf("c1", "draft"));
  });

  it("같은 ref 의 파일이 둘이고 앞이 draft, 뒤가 published 면 승인 취소가 뒤 파일을 draft 로 내린다 (C9K-469 L-c)", async () => {
    const repo = await repoWith({ "a.md": fileOf("c1", "draft"), "b.md": fileOf("c1", "published") });
    const expressions = fileExpressionStore(repo);
    expect((await expressions.find(`${SID}:c1`))?.status).toBe("published");
    const result = await unapproveExpression({ keys, expressions }, { keyId: OWNER_KEY, sessionId: SID, candidateId: "c1" });
    expect(result.status).toBe("draft");
    const dir = path.join(repo, "content", "expressions");
    expect(await readFile(path.join(dir, "a.md"), "utf8")).toBe(fileOf("c1", "draft"));
    expect(await readFile(path.join(dir, "b.md"), "utf8")).toBe(fileOf("c1", "draft"));
  });

  it("CRLF 파일도 목록에 나오고, 승인 취소가 CRLF 를 지킨 채 status 만 바꾼다 (C9K-469 L-d)", async () => {
    const crlf = (raw: string) => raw.replace(/\n/g, "\r\n");
    const repo = await repoWith({ [`${SID}-c1.md`]: crlf(fileOf("c1", "published")) });
    const expressions = fileExpressionStore(repo);
    expect((await expressions.list()).map((e) => e.ref)).toEqual([`${SID}:c1`]);
    await unapproveExpression({ keys, expressions }, { keyId: OWNER_KEY, sessionId: SID, candidateId: "c1" });
    expect(await readFile(path.join(repo, "content", "expressions", `${SID}-c1.md`), "utf8")).toBe(crlf(fileOf("c1", "draft")));
  });

  it("읽지 못한 파일은 목록에서 빠지되 수와 이름을 경고로 남긴다 (C9K-469 L-d)", async () => {
    const repo = await repoWith({ "ok.md": fileOf("c1", "published"), "broken.md": "본문만 있는 파일" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect((await fileExpressionStore(repo).list()).map((e) => e.ref)).toEqual([`${SID}:c1`]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain("1개");
      expect(String(warn.mock.calls[0][0])).toContain("broken.md");
    } finally {
      warn.mockRestore();
    }
  });

  it("줄바꿈이 섞인 파일도 승인 취소 뒤 다시 읽으면 draft 다 (PR #61 리뷰 중간 1)", async () => {
    const raw = `---\r\nref: "${SID}:c1"\napprovedAt: 2026-12-03\nstatus: published\n---\n\n본문\n`;
    const repo = await repoWith({ [`${SID}-c1.md`]: raw });
    const expressions = fileExpressionStore(repo);
    const result = await unapproveExpression({ keys, expressions }, { keyId: OWNER_KEY, sessionId: SID, candidateId: "c1" });
    expect(result.status).toBe("draft");
    const after = await readFile(path.join(repo, "content", "expressions", `${SID}-c1.md`), "utf8");
    expect(readExpressionFile(after)?.status).toBe("draft");
    expect((await expressions.find(`${SID}:c1`))?.status).toBe("draft");
  });

  it("디렉터리가 없으면 빈 목록이다", async () => {
    root = await mkdtemp(path.join(tmpdir(), "expr-"));
    expect(await fileExpressionStore(root).list()).toEqual([]);
  });
});
