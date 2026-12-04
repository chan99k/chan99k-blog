import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileExpressionStore } from "./adapters";

// 읽기와 쓰기의 관용도가 다시 어긋나는 회귀를 흉내 낸다. withStatus 만 null 을 돌려주게 바꾼다
vi.mock("./expressionFile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./expressionFile")>();
  return { ...actual, withStatus: () => null };
});

const SID = "11111111-1111-4111-8111-111111111111";
const fileOf = (status: string) => `---\nref: "${SID}:c1"\napprovedAt: 2026-12-03\nstatus: ${status}\n---\n\n본문\n`;

describe("고쳐 쓰지 못하는 표현 파일 (PR #61 리뷰 중간 1)", () => {
  let root: string | null = null;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = null;
  });

  it("ref 가 맞는 파일을 고쳐 쓰지 못하면 조용히 넘기지 않고 오류를 올리며, 같은 ref 의 다른 파일도 쓰지 않는다", async () => {
    root = await mkdtemp(path.join(tmpdir(), "expr-"));
    const dir = path.join(root, "content", "expressions");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "a.md"), fileOf("published"), "utf8");
    await writeFile(path.join(dir, "b.md"), fileOf("published"), "utf8");
    await expect(fileExpressionStore(root).setStatus(`${SID}:c1`, "draft")).rejects.toThrow(/a\.md, b\.md/);
    expect(await readFile(path.join(dir, "a.md"), "utf8")).toBe(fileOf("published"));
    expect(await readFile(path.join(dir, "b.md"), "utf8")).toBe(fileOf("published"));
  });
});
