import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { parseJsonBody, requireContent } from "../../src/interfaces/http/body";
import { AppError } from "../../src/errors";

describe("parseJsonBody", () => {
  it("parses a valid JSON body", async () => {
    const app = new Hono();
    app.post("/x", async (c) => c.json(await parseJsonBody<{ a?: string }>(c.req)));
    const res = await app.request("/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ a: "b" }),
    });
    expect(await res.json()).toEqual({ a: "b" });
  });

  it("falls back to {} when the body is missing", async () => {
    const app = new Hono();
    app.post("/x", async (c) => c.json(await parseJsonBody<{ a?: string }>(c.req)));
    const res = await app.request("/x", { method: "POST" });
    expect(await res.json()).toEqual({});
  });

  it("falls back to {} on invalid JSON", async () => {
    const app = new Hono();
    app.post("/x", async (c) => c.json(await parseJsonBody<{ a?: string }>(c.req)));
    const res = await app.request("/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(await res.json()).toEqual({});
  });

  it("parses a valid JSON body even when content-type is not application/json", async () => {
    const app = new Hono();
    app.post("/x", async (c) => c.json(await parseJsonBody<{ a?: string }>(c.req)));
    const res = await app.request("/x", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ a: "b" }),
    });
    expect(await res.json()).toEqual({ a: "b" });
  });
});

describe("requireContent", () => {
  it("returns the string when content is a string", () => {
    expect(requireContent("hello")).toBe("hello");
  });

  it.each([123, {}, [], null, true, undefined])(
    "throws AppError for non-string content: %p",
    (value) => {
      try {
        requireContent(value);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect((e as AppError).code).toBe("VALIDATION_ERROR");
        expect((e as AppError).status).toBe(400);
        expect((e as AppError).message).toBe("content는 문자열이어야 합니다");
      }
    },
  );
});
