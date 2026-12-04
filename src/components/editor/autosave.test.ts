import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { autoSaveBlocked, scheduleAutoSave, type AutoSaveState } from "./autosave";
import { recordNoticeFor } from "./mismatch";
import type { ReadPostResult } from "@/lib/adminApi";

const DELAY = 1500;

const editing: AutoSaveState = { dirty: true, loading: false, readOnly: false, notice: null };

const record = (status: "draft" | "published"): ReadPostResult["record"] =>
  ({
    slug: "demoted",
    category: "backend",
    frontmatter: { title: "t", summary: "s", publishedAt: "2026-01-01", category: "backend", tags: ["a"], status },
    body: "",
  }) as ReadPostResult["record"];

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** 입력이 멈춘 뒤 DELAY 가 지나도록 시간을 흘리고, save 가 몇 번 불렸는지 돌려준다 */
function typeThenIdle(state: AutoSaveState): number {
  const save = vi.fn();
  scheduleAutoSave(state, save, DELAY);
  vi.advanceTimersByTime(DELAY * 2);
  return save.mock.calls.length;
}

describe("자동 저장 정지 (C9K-366)", () => {
  it("멀쩡한 글은 입력이 멈추면 한 번 저장한다", () => {
    expect(typeThenIdle(editing)).toBe(1);
  });

  it("기록이 어긋난 글은 편집해도 자동 저장 요청이 나가지 않는다", () => {
    const notice = recordNoticeFor({ record: record("draft"), stateMismatch: true });
    expect(notice).not.toBeNull();
    expect(typeThenIdle({ ...editing, notice })).toBe(0);
  });

  it("기록이 깨진 글도 편집해도 자동 저장 요청이 나가지 않는다", () => {
    const notice = recordNoticeFor({ record: record("draft"), eventsBroken: true });
    expect(notice).toContain("content/.events/demoted.jsonl");
    expect(typeThenIdle({ ...editing, notice })).toBe(0);
  });

  it("안내가 떠 있는 동안 계속 편집해도(타이머를 다시 걸어도) 요청은 나가지 않는다", () => {
    const save = vi.fn();
    const notice = recordNoticeFor({ record: record("draft"), eventsBroken: true });
    for (let i = 0; i < 5; i++) {
      scheduleAutoSave({ ...editing, notice }, save, DELAY);
      vi.advanceTimersByTime(DELAY / 2);
    }
    vi.advanceTimersByTime(DELAY * 2);
    expect(save).not.toHaveBeenCalled();
  });

  it("저장이나 전이가 성공해 다시 읽은 결과가 멀쩡하면 안내가 풀려 자동 저장이 다시 동작한다", () => {
    for (const broken of [{ stateMismatch: true as const }, { eventsBroken: true as const }]) {
      const before = recordNoticeFor({ record: record("draft"), ...broken });
      expect(typeThenIdle({ ...editing, notice: before })).toBe(0);
      // 성공 뒤 readPost 결과에는 표시가 없다 -> 편집기는 이 값으로 안내를 다시 맞춘다
      const after = recordNoticeFor({ record: record("draft") });
      expect(after).toBeNull();
      expect(typeThenIdle({ ...editing, notice: after })).toBe(1);
    }
  });

  it("깨짐과 어긋남이 함께 올 일은 없지만 오면 깨짐 안내가 먼저다", () => {
    const notice = recordNoticeFor({ record: record("draft"), eventsBroken: true, stateMismatch: true });
    expect(notice).toContain("읽을 수 없습니다");
  });

  it("정리 함수를 부르면 걸린 타이머가 거둬진다", () => {
    const save = vi.fn();
    const cancel = scheduleAutoSave(editing, save, DELAY);
    cancel();
    vi.advanceTimersByTime(DELAY * 2);
    expect(save).not.toHaveBeenCalled();
  });

  it("기존 정지 조건(변경 없음, 로딩 중, 보관된 글)도 그대로다", () => {
    expect(autoSaveBlocked({ ...editing, dirty: false })).toBe(true);
    expect(autoSaveBlocked({ ...editing, loading: true })).toBe(true);
    expect(autoSaveBlocked({ ...editing, readOnly: true })).toBe(true);
    expect(autoSaveBlocked(editing)).toBe(false);
  });
});
