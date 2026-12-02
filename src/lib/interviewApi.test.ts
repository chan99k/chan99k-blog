import { describe, it, expect, vi, afterEach } from "vitest";
import { INTERVIEW_ERROR_CODES } from "@interview-domain/ErrorCode";
import {
  ApiError,
  checkOwnerAccess,
  createSession,
  isUnauthorized,
  needsOwnerLogin,
  messageFor,
  parseTurnsRemaining,
  sendMessage,
  verifyInvite,
} from "./interviewApi";

describe("messageFor", () => {
  it("워커가 던지는 모든 에러 코드에 문구가 있다", () => {
    for (const code of INTERVIEW_ERROR_CODES) {
      const text = messageFor(new ApiError(code, 400, "raw"));
      expect(text, `${code}에 매핑이 없다`).not.toBe("raw");
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it("모르는 코드는 서버 메시지로 폴백한다", () => {
    expect(messageFor(new ApiError("SOMETHING_NEW", 400, "서버가 준 설명"))).toBe("서버가 준 설명");
  });

  it("ApiError가 아닌 실패(네트워크 등)도 문구를 준다", () => {
    expect(messageFor(new TypeError("Failed to fetch"))).toContain("오류");
  });

  it("만료와 회수를 다른 문구로 구분한다 — 사용자의 다음 행동이 다르다", () => {
    const expired = messageFor(new ApiError("INVITE_EXPIRED", 403, ""));
    const revoked = messageFor(new ApiError("INVITE_REVOKED", 403, ""));
    expect(expired).not.toBe(revoked);
  });

  it("한도 소진 문구는 턴이 아니라 답변을 쓴다", () => {
    expect(messageFor(new ApiError("RATE_LIMITED", 429, ""))).toContain("답변");
  });

  it("닫힌 세션 문구는 마무리를 알린다", () => {
    expect(messageFor(new ApiError("SESSION_ENDED", 409, ""))).toContain("마무리");
  });
});

describe("isUnauthorized", () => {
  it("인증 부재만 참 — 안내로 다룰 경로다", () => {
    expect(isUnauthorized(new ApiError("INVALID_KEY", 401, ""))).toBe(true);
    expect(isUnauthorized(new ApiError("ACCESS_REQUIRED", 401, ""))).toBe(true);
  });

  it("한도 소진은 인증 문제가 아니다 — 초대 링크로 다시 오라고 하면 틀린 안내다", () => {
    expect(isUnauthorized(new ApiError("RATE_LIMITED", 429, ""))).toBe(false);
    expect(isUnauthorized(new ApiError("BUDGET_EXCEEDED", 503, ""))).toBe(false);
  });

  it("ApiError가 아니면 거짓", () => {
    expect(isUnauthorized(new Error("boom"))).toBe(false);
  });
});

describe("needsOwnerLogin", () => {
  it("쿠키가 없거나 만료된 401 과 owner 가 아닌 403 은 로그인으로 풀린다", () => {
    expect(needsOwnerLogin(new ApiError("INVALID_KEY", 401, ""))).toBe(true);
    expect(needsOwnerLogin(new ApiError("ACCESS_REQUIRED", 401, ""))).toBe(true);
    expect(needsOwnerLogin(new ApiError("ACCESS_FORBIDDEN", 403, ""))).toBe(true);
  });

  it("다른 사람의 세션(403 SESSION_FORBIDDEN)이나 한도, 서버 오류는 로그인으로 풀리지 않는다", () => {
    expect(needsOwnerLogin(new ApiError("SESSION_FORBIDDEN", 403, ""))).toBe(false);
    expect(needsOwnerLogin(new ApiError("BUDGET_EXCEEDED", 503, ""))).toBe(false);
    expect(needsOwnerLogin(new Error("boom"))).toBe(false);
  });
});

describe("parseTurnsRemaining", () => {
  it("0 이상 정수 문자열을 숫자로 읽는다", () => {
    expect(parseTurnsRemaining("0")).toBe(0);
    expect(parseTurnsRemaining("15")).toBe(15);
  });

  it("없으면 null", () => {
    expect(parseTurnsRemaining(null)).toBeNull();
  });

  it("정수가 아니면 null", () => {
    for (const raw of ["", "-1", "1.5", " 3", "abc", "1e3"]) {
      expect(parseTurnsRemaining(raw), `${JSON.stringify(raw)}가 null이 아니다`).toBeNull();
    }
  });

  it("안전한 정수 범위를 넘으면 null", () => {
    expect(parseTurnsRemaining("9007199254740992")).toBeNull();
  });
});

describe("verifyInvite 남은 횟수", () => {
  const verified = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  afterEach(() => vi.unstubAllGlobals());

  it("검증 응답의 남은 횟수를 숫자로 돌려준다", async () => {
    for (const turns of [15, 0]) {
      vi.stubGlobal("fetch", vi.fn(async () => verified({ company: "acme", turnsRemaining: turns })));
      await expect(verifyInvite("t")).resolves.toEqual({ company: "acme", turnsRemaining: turns });
    }
  });

  it("남은 횟수가 0 이상 정수가 아니거나 없으면 null", async () => {
    const bodies = [
      { company: "acme", turnsRemaining: -1 },
      { company: "acme", turnsRemaining: 1.5 },
      { company: "acme", turnsRemaining: "3" },
      { company: "acme", turnsRemaining: null },
      { company: "acme" },
    ];
    for (const body of bodies) {
      vi.stubGlobal("fetch", vi.fn(async () => verified(body)));
      expect((await verifyInvite("t")).turnsRemaining, JSON.stringify(body)).toBeNull();
    }
  });
});

describe("면접 API 경로 (owner 전용, ADR-045 결정 1)", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("세션 생성과 답변은 /api/admin/interview 아래로 간다", async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith("/messages") ? new Response("data: {}\n\n") : json(201, { sessionId: "s1", messages: [] }),
    );
    vi.stubGlobal("fetch", fetch);

    await createSession("java-gc-pause");
    await sendMessage("s1", "답");

    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      "/api/admin/interview/sessions",
      "/api/admin/interview/sessions/s1/messages",
    ]);
  });

  it("접근 확인: 200 이면 true", async () => {
    const fetch = vi.fn(async () => json(200, { owner: true }));
    vi.stubGlobal("fetch", fetch);
    expect(await checkOwnerAccess()).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/api/admin/interview/access", { credentials: "include" });
  });

  it.each([
    [401, "INVALID_KEY"],
    [403, "ACCESS_FORBIDDEN"],
  ])("접근 확인: %i 이면 false (쿠키가 없거나 초대 링크의 쿠키다)", async (status, error) => {
    vi.stubGlobal("fetch", vi.fn(async () => json(status, { error })));
    expect(await checkOwnerAccess()).toBe(false);
  });

  it("접근 확인: 서버 오류는 false 가 아니라 던진다. 로그인 안내를 띄우면 틀린 안내다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(500, { error: "INTERNAL_ERROR" })));
    await expect(checkOwnerAccess()).rejects.toBeInstanceOf(ApiError);
  });

  it("인증이 없을 때의 문구는 초대 링크가 아니라 소유자 로그인을 말한다", () => {
    const text = messageFor(new ApiError("INVALID_KEY", 401, ""));
    expect(text).toContain("소유자");
    expect(text).not.toContain("초대");
  });
});

describe("sendMessage 재시도 (ADR-041)", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("상류 실패는 경유지를 다시 뽑도록 새 요청으로 다시 보낸다", async () => {
    vi.useFakeTimers();
    const responses = [json(502, { error: "CLAUDE_API_ERROR" }), new Response("data: {}\n\n")];
    const fetch = vi.fn(async () => responses.shift()!);
    vi.stubGlobal("fetch", fetch);
    const onRetry = vi.fn();

    const pending = sendMessage("s1", "답", { onRetry });
    await vi.runAllTimersAsync();

    expect((await pending).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledWith(1, 8);
  });

  it("상류 실패가 아니면 한 번만 보낸다", async () => {
    const fetch = vi.fn(async () => json(429, { error: "RATE_LIMITED" }));
    vi.stubGlobal("fetch", fetch);

    await expect(sendMessage("s1", "답")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
