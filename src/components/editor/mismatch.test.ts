import { describe, it, expect } from "vitest";
import { mismatchNoticeFor } from "./mismatch";
import type { ReadPostResult } from "@/lib/adminApi";

const record = (status: "draft" | "published"): ReadPostResult["record"] =>
  ({
    slug: "demoted",
    category: "backend",
    frontmatter: { title: "t", summary: "s", publishedAt: "2026-01-01", category: "backend", tags: ["a"], status },
    body: "",
  }) as ReadPostResult["record"];

describe("mismatchNoticeFor", () => {
  it("어긋난 글은 두 복구 길(기록에 맞추기, 로그 지우기)을 담은 안내를 돌려준다", () => {
    const notice = mismatchNoticeFor({ record: record("draft"), stateMismatch: true });
    expect(notice).toContain("frontmatter 의 status 를 published 로 기록에 맞추거나");
    expect(notice).toContain("content/.events/demoted.jsonl");
  });

  it("저장 뒤 다시 읽은 결과가 어긋나지 않으면 null 이라 안내와 자동 저장 정지가 풀린다", () => {
    // 처음 열 때는 어긋났고, 로그를 지운 뒤 Cmd+S 저장이 성공해 다시 읽은 상황
    expect(mismatchNoticeFor({ record: record("draft"), stateMismatch: true })).not.toBeNull();
    expect(mismatchNoticeFor({ record: record("draft") })).toBeNull();
  });
});

describe("brokenNoticeFor", () => {
  it("깨진 기록은 어긋남과 다른 안내(로그 파일을 고치거나 지우기)를 돌려준다", async () => {
    const { brokenNoticeFor } = await import("./mismatch");
    const notice = brokenNoticeFor({ record: record("draft"), eventsBroken: true });
    expect(notice).toContain("읽을 수 없습니다");
    expect(notice).toContain("content/.events/demoted.jsonl");
    expect(notice).not.toContain("기록에 맞추거나");
    expect(brokenNoticeFor({ record: record("draft") })).toBeNull();
  });
});
