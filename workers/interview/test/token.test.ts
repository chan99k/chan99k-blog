import { describe, it, expect } from "vitest";
import { sign, verify } from "../src/infrastructure/crypto/token";

const SECRET = "test-signing-secret";

describe("token", () => {
  it("round-trips a valid key", async () => {
    const token = await sign("admin-123", SECRET);
    expect(await verify(token, SECRET)).toBe("admin-123");
  });

  it("rejects a token signed with a different secret (위조)", async () => {
    const token = await sign("admin-123", SECRET);
    expect(await verify(token, "wrong-secret")).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await sign("admin-123", SECRET);
    const [p, exp, sig] = token.split(".");
    const tampered = [p, exp, sig.slice(0, -2) + "xy"].join(".");
    expect(await verify(tampered, SECRET)).toBeNull();
  });

  it("rejects an expired token (만료)", async () => {
    const token = await sign("admin-123", SECRET, -1); // 이미 만료
    expect(await verify(token, SECRET)).toBeNull();
  });

  it("rejects malformed input", async () => {
    expect(await verify("garbage", SECRET)).toBeNull();
  });
});
