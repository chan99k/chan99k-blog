import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KV_DELAY_REMOVED_NOTICE,
  ERASE_CONFIRM_FALLBACK,
  eraseConfirmMatches,
  eraseConfirmPhrase,
  describeErase,
  eraseInviteRecords,
  formatKrw,
  readOpsSummary,
  removeInvite,
  revokeInvite,
  spendPercent,
  stamp,
  accessLevelLabel,
} from "./opsApi";

const ROOT = join(__dirname, "..", "..");

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return calls;
}

describe("운영 API 클라이언트", () => {
  it("요약은 쿠키를 실어 캐시 없이 받는다", async () => {
    const calls = stubFetch(200, { invites: [] });
    await readOpsSummary();
    expect(calls[0].url).toBe("/api/admin/ops/summary");
    expect(calls[0].init).toMatchObject({ credentials: "include", cache: "no-store" });
  });

  it("지우기는 DELETE, 회수는 POST 이고 초대 링크 id 를 인코딩한다", async () => {
    const calls = stubFetch(200, { keyId: "invite:a", removed: { chatTurns: 0 } });
    await eraseInviteRecords("invite:a");
    await removeInvite("invite:a");
    await revokeInvite("invite:a");
    expect(calls.map((c) => [c.init?.method, c.url])).toEqual([
      ["DELETE", "/api/admin/ops/invites/invite%3Aa/records"],
      ["DELETE", "/api/admin/ops/invites/invite%3Aa"],
      ["POST", "/api/admin/ops/invites/invite%3Aa/revoke"],
    ]);
    expect(calls.every((c) => c.init?.credentials === "include")).toBe(true);
  });

  it("403 은 소유자 로그인 안내로 가는 오류다", async () => {
    stubFetch(403, { error: "ACCESS_FORBIDDEN", message: "owner만 사용할 수 있습니다" });
    await expect(readOpsSummary()).rejects.toMatchObject({ status: 403, code: "ACCESS_FORBIDDEN" });
  });
});

describe("지우기 결과 안내", () => {
  const removed = { chatTurns: 2 };

  it("기록 지우기는 회수했다고만 알린다. 회수 상태를 다시 확인하라는 안내는 없다 (C9K-501)", () => {
    const text = describeErase({ keyId: "invite:a", removed });
    expect(text).toBe("지운 것: 턴 기록 2건, 쓴 질문 수와 줄 상태. 링크는 회수했습니다.");
    expect(text).not.toContain("회수가 남지 않았습니다");
    expect(text).not.toContain("KV 반영");
  });

  it("초대 레코드까지 지웠으면 KV 반영 지연만 알리고, 레코드가 다시 보이면 한 번 더 지우라고 한다", () => {
    const text = describeErase({ keyId: "invite:a", removed, recordRemoved: true });
    expect(text).toContain("초대 레코드와 초대 링크 상태도 지웠습니다");
    expect(text.endsWith(KV_DELAY_REMOVED_NOTICE)).toBe(true);
    expect(describeErase({ keyId: "invite:a", removed, recordRemoved: false })).toContain("한 번 더 지워 주세요");
  });

  it("초대 링크 상태를 읽지 못한 오류(503)는 다시 시도 안내 문구로 바뀐다", async () => {
    const { messageFor, ApiError } = await import("./interviewApi");
    expect(messageFor(new ApiError("INVITE_STATE_UNAVAILABLE", 503, "x"))).toContain("잠시 뒤 다시 시도");
  });
});

describe("표시 도우미", () => {
  it("금액, 비율, 시각", () => {
    expect(formatKrw(812.5)).toBe("813원");
    expect(formatKrw(10000)).toBe("10,000원");
    expect(spendPercent(2500, 10000)).toBe(25);
    expect(spendPercent(20000, 10000)).toBe(100);
    expect(spendPercent(1, 0)).toBe(0);
    expect(stamp("2026-12-04T03:05:59.000Z")).toBe("2026-12-04 03:05");
    expect(stamp(undefined)).toBe("-");
  });

  it("열람 등급 (C9K-503). 값이 없거나 모르는 값은 포트폴리오다", () => {
    expect(accessLevelLabel("portfolio")).toBe("포트폴리오");
    expect(accessLevelLabel("sensitive")).toBe("민감 자료");
    expect(accessLevelLabel(undefined)).toBe("포트폴리오");
    expect(accessLevelLabel("Sensitive")).toBe("포트폴리오");
  });
});

/**
 * 정적 export 와 워커 라우팅의 경계. 워커는 자산 우선이라(ADR-034, run_worker_first 미사용) `out/api/...` 에 파일이
 * 생기면 그 주소는 워커(소유자 검사)를 거치지 않고 자산으로 나간다. 그래서 정적 산출물이 `/api/` 아래를 만들지 않아야 한다.
 */
describe("운영 경로는 정적 자산이 가로채지 않는다", () => {
  it("Next 앱과 public 에 /api 경로가 없다", () => {
    expect(existsSync(join(ROOT, "src", "app", "api"))).toBe(false);
    expect(existsSync(join(ROOT, "public", "api"))).toBe(false);
  });

  it("워커 설정이 run_worker_first 를 켜지 않고 자산 디렉터리는 out 이다", () => {
    const toml = readFileSync(join(ROOT, "workers", "interview", "wrangler.toml"), "utf8");
    expect(toml).not.toMatch(/^\s*run_worker_first\s*=/m);
    expect(toml).toMatch(/directory\s*=\s*"\.\.\/\.\.\/out"/);
  });

  it("운영 화면의 정적 페이지는 데이터를 싣지 않고 API 로만 받는다", () => {
    const page = readFileSync(join(ROOT, "src", "app", "write", "ops", "page.tsx"), "utf8");
    expect(page).not.toMatch(/@\/lib\/content|\.velite/);
    expect(page).toContain("OpsScreen");
  });
});

describe("초대 레코드까지 지우기의 확인 문구 (C9K-471)", () => {
  it("회사 이름을 그대로 쳐야 맞다. 앞뒤 공백과 NFC/NFD 차이는 무시한다", () => {
    expect(eraseConfirmMatches("테스트회사", "테스트회사")).toBe(true);
    expect(eraseConfirmMatches("  테스트회사 ", " 테스트회사")).toBe(true);
    expect(eraseConfirmMatches("테스트회사".normalize("NFD"), "테스트회사")).toBe(true);
    expect(eraseConfirmMatches("테스트", "테스트회사")).toBe(false);
    expect(eraseConfirmMatches("", "테스트회사")).toBe(false);
  });

  it("회사 이름이 비면 빈 입력으로 열리지 않고 고정 문구를 쳐야 한다", () => {
    expect(eraseConfirmPhrase("  ")).toBe(ERASE_CONFIRM_FALLBACK);
    expect(eraseConfirmMatches("", "")).toBe(false);
    expect(eraseConfirmMatches("   ", "")).toBe(false);
    expect(eraseConfirmMatches(ERASE_CONFIRM_FALLBACK, "")).toBe(true);
  });
});
