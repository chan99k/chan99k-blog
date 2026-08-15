import { describe, it, expect, beforeEach } from "vitest";
import {
  getServerSnapshot,
  getSnapshot,
  refreshQuestion,
  resetQuestionStore,
  subscribe,
} from "./questionStore";

describe("questionStore", () => {
  beforeEach(() => {
    resetQuestionStore();
  });

  it("서버 스냅샷은 항상 null — 정적 HTML에 질문이 박히면 새로고침이 무의미해진다", () => {
    expect(getServerSnapshot()).toBeNull();
  });

  it("클라이언트 스냅샷은 질문을 돌려준다", () => {
    expect(getSnapshot()).not.toBeNull();
  });

  it("연속 호출이 같은 참조를 돌려준다 — useSyncExternalStore의 요구조건", () => {
    expect(getSnapshot()).toBe(getSnapshot());
  });

  it("refresh는 구독자에게 알린다", () => {
    let calls = 0;
    const unsubscribe = subscribe(() => {
      calls += 1;
    });
    refreshQuestion();
    expect(calls).toBe(1);
    unsubscribe();
  });

  it("구독 해제 후에는 알리지 않는다", () => {
    let calls = 0;
    subscribe(() => {
      calls += 1;
    })();
    refreshQuestion();
    expect(calls).toBe(0);
  });

  it("refresh는 직전 질문과 다른 질문을 내놓는다", () => {
    const before = getSnapshot();
    refreshQuestion();
    expect(getSnapshot()).not.toBe(before);
  });
});
