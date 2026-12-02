import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SCENES } from "./index";

/**
 * 장면 규격의 문구는 클라이언트 번들로 공개된다. 프로젝트 파일이 아직 없는 프로젝트의 규격을 미리
 * 넣으면 소유자가 검토하지 않은 글이 배포 즉시 공개된다(C9K-431 리뷰).
 */
describe("장면 규격 목록", () => {
  for (const slug of Object.keys(SCENES)) {
    it(`${slug} 는 프로젝트 파일(content/projects/${slug}.mdx)이 있다`, () => {
      expect(existsSync(join(process.cwd(), "content", "projects", `${slug}.mdx`))).toBe(true);
    });
    it(`${slug} 의 키와 slug 가 같다`, () => {
      expect(SCENES[slug].slug).toBe(slug);
    });
  }
});
