import { describe, it, expect, beforeEach, vi } from "vitest";
import { loadKey, saveKey, clearKey } from "./keyStore";

function installLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

describe("keyStore", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("save 후 load로 같은 키를 돌려준다", () => {
    installLocalStorage();
    expect(loadKey()).toBeNull();
    saveKey("ADMIN-KEY");
    expect(loadKey()).toBe("ADMIN-KEY");
  });

  it("clear 후 load는 null", () => {
    installLocalStorage();
    saveKey("K");
    clearKey();
    expect(loadKey()).toBeNull();
  });

  it("localStorage가 없으면 load는 null, save/clear는 throw하지 않는다", () => {
    // 스텁 미설치 상태(node env엔 localStorage 없음)
    expect(loadKey()).toBeNull();
    expect(() => saveKey("K")).not.toThrow();
    expect(() => clearKey()).not.toThrow();
  });
});
