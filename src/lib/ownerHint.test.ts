import { describe, expect, it } from "vitest";
import { hasOwnerHint } from "./ownerHint";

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
