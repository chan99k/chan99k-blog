import { describe, expect, it, afterEach, vi } from "vitest";
import { hasOwnerHint, readOwnerHint } from "./ownerHint";

describe("hasOwnerHint", () => {
  it("표시 쿠키가 있으면 true", () => {
    expect(hasOwnerHint("owner_hint=1")).toBe(true);
    expect(hasOwnerHint("theme=dark; owner_hint=1; other=x")).toBe(true);
  });

  it("없거나 값이 다르거나 이름만 비슷하면 false", () => {
    for (const cookie of ["", "theme=dark", "owner_hint=0", "owner_hint=", "not_owner_hint=1", "owner_hint=10"]) {
      expect(hasOwnerHint(cookie), JSON.stringify(cookie)).toBe(false);
    }
  });
});

describe("readOwnerHint", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("이 브라우저의 쿠키에서 표시를 읽는다", () => {
    vi.stubGlobal("document", { cookie: "theme=dark; owner_hint=1" });
    expect(readOwnerHint()).toBe(true);
    vi.stubGlobal("document", { cookie: "theme=dark" });
    expect(readOwnerHint()).toBe(false);
  });

  it("쿠키 접근이 던지면 방문자로 본다", () => {
    vi.stubGlobal("document", {
      get cookie(): string {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    expect(readOwnerHint()).toBe(false);
  });
});
