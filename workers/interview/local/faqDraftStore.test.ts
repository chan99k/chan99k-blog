import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileFaqDraftStore } from "./adapters";

describe("새 FAQ 파일 저장소 (C9K-436)", () => {
  let root: string | null = null;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = null;
  });

  it("content/faq/<slug>.md 를 만든다. 폴더가 없으면 만든다", async () => {
    root = await mkdtemp(path.join(tmpdir(), "faq-"));
    expect(await fileFaqDraftStore(root).create("gc-pause", "본문\n")).toBe(true);
    expect(await readFile(path.join(root, "content", "faq", "gc-pause.md"), "utf8")).toBe("본문\n");
  });

  it("같은 이름의 파일이 있으면 덮어쓰지 않고 false 다", async () => {
    root = await mkdtemp(path.join(tmpdir(), "faq-"));
    const dir = path.join(root, "content", "faq");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "gc-pause.md"), "원래 답\n", "utf8");
    expect(await fileFaqDraftStore(root).create("gc-pause", "새 답\n")).toBe(false);
    expect(await readFile(path.join(dir, "gc-pause.md"), "utf8")).toBe("원래 답\n");
  });

  it("content/faq 를 벗어나는 이름은 쓰지 않는다", async () => {
    root = await mkdtemp(path.join(tmpdir(), "faq-"));
    await expect(fileFaqDraftStore(root).create("../escape", "x")).rejects.toThrow(/벗어납니다/);
  });
});
