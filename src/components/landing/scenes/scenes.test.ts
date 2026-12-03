import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SCENES } from "./index";

/**
 * 장면 규격의 문구는 클라이언트 번들로 공개된다. 규격이 있는 프로젝트가 아직 없거나, draft 이거나,
 * 랜딩에서 숨겨져 있으면 소유자가 검토하지 않은 글이 배포 즉시 공개된다(C9K-431 리뷰).
 * 그래서 규격의 slug 마다 프로젝트 파일이 있고, 발행돼 있고(draft 아님), 랜딩에 보이는지를 본다.
 */
function frontmatter(slug: string): Record<string, string> {
  const raw = readFileSync(join(process.cwd(), "content", "projects", `${slug}.mdx`), "utf8");
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const m = /^([A-Za-z][\w]*):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

describe("장면 규격 목록", () => {
  for (const slug of Object.keys(SCENES)) {
    it(`${slug} 는 프로젝트 파일(content/projects/${slug}.mdx)이 있다`, () => {
      expect(existsSync(join(process.cwd(), "content", "projects", `${slug}.mdx`))).toBe(true);
    });
    it(`${slug} 의 프로젝트는 발행돼 있고 랜딩에 보인다`, () => {
      const fm = frontmatter(slug);
      expect(fm.draft, "draft: true 인 프로젝트의 규격은 번들로 공개된다").not.toBe("true");
      expect(fm.showOnLanding, "showOnLanding: false 인 프로젝트의 규격은 번들로 공개된다").not.toBe("false");
    });
    it(`${slug} 의 키와 slug 가 같다`, () => {
      expect(SCENES[slug].slug).toBe(slug);
    });
  }

  it("frontmatter 읽기가 값을 제대로 읽는다(시험의 시험)", () => {
    expect(frontmatter("giftify").showOnLanding).toBe("true");
  });
});
