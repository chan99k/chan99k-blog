# freeplay 진입 재설계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** interview Worker 진입을 KeyGate-first에서 3-tier(익명 freeplay / 리뷰어 초대토큰 / owner)로 재설계한다.

**Architecture:** Cloudflare Worker(Hono)가 tier를 해석하고 rate-limit이 tier별로 분기한다. 익명은 IP 바운드 일 5턴(Turnstile 게이트), 리뷰어는 서명 초대토큰으로 총 15턴 AND 21일 바운드, owner는 기존 localStorage 키(일20/월150). 세션 계약(`/api/interview/sessions*`)은 불변 — auth/rate-limit 미들웨어만 tier를 처리한다. 쿠키 이름은 `trial_token`으로 3-tier 공통.

**Tech Stack:** TypeScript, Hono, Cloudflare Workers KV, Cloudflare Turnstile, Vitest + `@cloudflare/vitest-pool-workers`(백엔드), Vite + React + Vitest jsdom(프론트), Next.js 16 SSG(블로그 CTA).

## Global Constraints

- 게이트 로직(auth/session/rate-limit/budget) 변경은 **ADR-033**이 유일한 근거 — 이 계획 범위 밖의 게이트 변경 금지.
- 3-tier 한도: 익명 IP당 일 5턴 / 리뷰어 총 15턴 AND 21일 만료(먼저 걸리는 것) / owner 일 20·월 150.
- 전역 월 15,000원 hard cap 불변 — `src/lib/budget.ts`는 건드리지 않는다.
- 쿠키: `trial_token=<token>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`.
- Turnstile은 유일한 신규 외부 경계 — 테스트에서 **반드시 목킹**, CI 실 네트워크 호출 금지(backend-testing.md).
- 시크릿(`TURNSTILE_SECRET`)은 코드·커밋 금지 — 테스트는 `vitest.config.ts` miniflare binding, 배포는 `wrangler secret put`.
- MVP는 Sonnet 단일 모델(`claude.ts` 불변), RAG 없음(ADR-026 Phase 3).
- 블로그는 SSG(`output: 'export'`) 유지 — CTA는 client 컴포넌트 한정.
- 커밋: Conventional Commits(type 영문, subject 한국어), Co-Authored-By 금지. 한국어 메시지는 임시파일 + `git commit -F`.
- 작업 디렉터리: 별도 명시 없으면 `workers/interview/`. 블로그 CTA만 레포 루트 `src/`.

## Preconditions (배포 전용 — 이 계획의 태스크가 아님)

로컬 구현+테스트는 아래 없이 가능하다(miniflare가 KV 시뮬레이션, Turnstile 목킹). **실제 배포에만** 필요:

- Turnstile site key(프론트) + secret key(`TURNSTILE_SECRET`, `wrangler secret put`).
- KV placeholder ID → 실 ID(Terraform, ADR-032).
- interview-worker 최초 배포(현재 미배포).

## File Structure

```
workers/interview/
  src/
    types.ts                 [~] Env에 TURNSTILE_SECRET 추가
    lib/
      kv.ts                  [~] KeyRecord를 owner|reviewer 판별 유니온으로
      turnstile.ts           [+] Turnstile siteverify (외부 경계)
    middleware/
      rate-limit.ts          [~] tier 분기(anon/reviewer/owner)
    routes/
      trial.ts               [~] /api/invite/verify 추가 + /api/trial/verify owner 가드
      freeplay.ts            [+] /api/freeplay-session (Turnstile → 익명 세션)
    index.ts                 [~] freeplay 라우트 마운트
  scripts/
    mint-invite.mjs          [+] 공고별 리뷰어 초대토큰 발급
  test/
    turnstile.test.ts        [+]  freeplay.test.ts [+]  (trial/rate-limit/kv/interview 갱신)
  web/src/
    lib/keyStore.ts          [~] 리뷰어 초대토큰 저장 추가
    lib/entry.ts             [+] URL ?invite 파싱(순수 함수, 테스트 대상)
    api/client.ts            [~] verifyInvite / freeplaySession 추가
    screens/Freeplay.tsx     [+] 시작 CTA + Turnstile + 소진 안내
    screens/KeyGate.tsx      [-] 삭제(수동 키 입력 폐기)
    App.tsx                  [~] invite 캡처 / owner 재개 / 익명 freeplay 분기
  wrangler.toml              (변경 없음 — 시크릿은 wrangler secret)
src/components/InterviewCTA.tsx [~] ?invite 패스스루(client)
```

---

### Task 1: KeyRecord 판별 유니온 + Env TURNSTILE_SECRET

**Files:**
- Modify: `workers/interview/src/lib/kv.ts:3-8` (KeyRecord)
- Modify: `workers/interview/src/types.ts:1-10` (Env)
- Modify(테스트 tier 문자열): `workers/interview/test/kv.test.ts`, `test/trial.test.ts`, `test/rate-limit.test.ts`, `test/interview.test.ts`

**Interfaces:**
- Produces: `KeyRecord = OwnerKeyRecord | ReviewerKeyRecord`; `OwnerKeyRecord{key; tier:"owner"; dailyLimit; monthlyLimit}`; `ReviewerKeyRecord{key; tier:"reviewer"; tag; totalLimit; expiresAt; revoked}`. `Env.TURNSTILE_SECRET: string`.
- Note: 리뷰어 사용량은 KeyRecord가 아니라 COUNTERS KV `total:{key}`가 SSOT(설계문서의 `totalUsed`는 카운터로 대체 — 이중 SoT 회피).

- [ ] **Step 1: 기존 tier 문자열 테스트를 "owner"로 갱신(먼저 실패 유도)**

`test/kv.test.ts`에서 `tier: "sonnet"` → `tier: "owner"`, `expect(rec?.tier).toBe("sonnet")` → `toBe("owner")`.
`test/trial.test.ts`: `tier: "sonnet"` → `"owner"`, `dailyLimit: 15, monthlyLimit: 50` 유지, `expect(...).tier).toBe("sonnet")` → `toBe("owner")`.
`test/rate-limit.test.ts`: `lim-1`/`mon-1` 레코드의 `tier: "sonnet"` → `"owner"`.
`test/interview.test.ts`: `admin-1`/`admin-2`의 `tier: "sonnet"` → `"owner"`.

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test -- --run` (workers/interview)
Expected: 타입 에러 — `"owner"`가 `KeyRecord.tier: "sonnet"`에 할당 불가.

- [ ] **Step 3: KeyRecord 유니온 구현**

`workers/interview/src/lib/kv.ts` 상단 KeyRecord 교체:

```ts
export interface OwnerKeyRecord {
  key: string;
  tier: "owner";
  dailyLimit: number;
  monthlyLimit: number;
}
export interface ReviewerKeyRecord {
  key: string;
  tier: "reviewer";
  tag: string;          // 어느 공고에서 왔는지 추적
  totalLimit: number;   // 총량 상한(리셋 없음). 사용량은 COUNTERS `total:{key}`
  expiresAt: number;    // unix seconds
  revoked: boolean;
}
export type KeyRecord = OwnerKeyRecord | ReviewerKeyRecord;
```

`getKey` 시그니처는 그대로(`Promise<KeyRecord | null>`).

- [ ] **Step 4: Env에 TURNSTILE_SECRET 추가**

`workers/interview/src/types.ts` Env 인터페이스에 추가:

```ts
  ANTHROPIC_API_KEY: string;
  TURNSTILE_SECRET: string;
  ASSETS: Fetcher; // 정적 SPA 서빙
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `npm test -- --run`
Expected: PASS (tier "owner" 반영, 유니온 컴파일).

- [ ] **Step 6: Commit**

```bash
git add workers/interview/src/lib/kv.ts workers/interview/src/types.ts workers/interview/test/
git commit -F <임시파일>   # feat: 면접 키 레코드를 owner/reviewer tier 유니온으로 확장
```

### Task 2: Turnstile 검증 라이브러리

**Files:**
- Create: `workers/interview/src/lib/turnstile.ts`
- Create: `workers/interview/test/turnstile.test.ts`
- Modify: `workers/interview/vitest.config.ts:9-13` (TURNSTILE_SECRET binding)

**Interfaces:**
- Produces: `verifyTurnstile(token: string, secret: string, ip?: string): Promise<boolean>`

- [ ] **Step 1: 실패 테스트 작성**

`workers/interview/test/turnstile.test.ts`:

```ts
import { describe, it, expect, vi, afterEach } from "vitest";
import { verifyTurnstile } from "../src/lib/turnstile";

afterEach(() => vi.unstubAllGlobals());

describe("verifyTurnstile", () => {
  it("returns true when siteverify reports success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ success: true }), { status: 200 })));
    expect(await verifyTurnstile("tok", "secret", "1.2.3.4")).toBe(true);
  });

  it("returns false when siteverify reports failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ success: false }), { status: 200 })));
    expect(await verifyTurnstile("tok", "secret")).toBe(false);
  });

  it("returns false on non-ok HTTP response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect(await verifyTurnstile("tok", "secret")).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run turnstile`
Expected: FAIL — `verifyTurnstile` 미정의.

- [ ] **Step 3: 구현**

`workers/interview/src/lib/turnstile.ts`:

```ts
// Turnstile siteverify — 유일한 신규 외부 경계. 테스트에서는 fetch를 stub한다.
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(
  token: string,
  secret: string,
  ip?: string,
): Promise<boolean> {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const res = await fetch(SITEVERIFY_URL, { method: "POST", body: form });
  if (!res.ok) return false;
  const data = (await res.json().catch(() => ({}))) as { success?: boolean };
  return data.success === true;
}
```

- [ ] **Step 4: 테스트용 시크릿 바인딩 추가**

`workers/interview/vitest.config.ts` miniflare.bindings에 추가:

```ts
            TOKEN_SIGNING_SECRET: "test-signing-secret",
            TRIAL_KEY_SEED: "test-key-seed",
            ANTHROPIC_API_KEY: "test-anthropic-key",
            TURNSTILE_SECRET: "test-turnstile-secret",
```

- [ ] **Step 5: 통과 확인**

Run: `npm test -- --run turnstile`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add workers/interview/src/lib/turnstile.ts workers/interview/test/turnstile.test.ts workers/interview/vitest.config.ts
git commit -F <임시파일>   # feat: Turnstile siteverify 검증 라이브러리 추가
```

### Task 3: 익명 freeplay 세션 라우트

**Files:**
- Create: `workers/interview/src/routes/freeplay.ts`
- Create: `workers/interview/test/freeplay.test.ts`
- Modify: `workers/interview/src/index.ts:9-10` (라우트 마운트)

**Interfaces:**
- Consumes: `verifyTurnstile`(Task 2), `sign`(lib/token), `AppError`.
- Produces: `POST /api/freeplay-session` — Turnstile 검증 후 `trial_token` 쿠키(`anon:<ip>` 서명) 발급. 익명 세션의 key 규약은 `anon:<ip>` 접두사(rate-limit이 이 접두사로 tier 판별).

- [ ] **Step 1: 실패 테스트 작성**

`workers/interview/test/freeplay.test.ts` — Turnstile은 모듈 목킹(외부 경계):

```ts
import { SELF } from "cloudflare:test";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/turnstile", () => ({
  verifyTurnstile: vi.fn(),
}));
import { verifyTurnstile } from "../src/lib/turnstile";

describe("POST /api/freeplay-session", () => {
  beforeEach(() => vi.mocked(verifyTurnstile).mockReset());

  it("issues an anon cookie when Turnstile passes", async () => {
    vi.mocked(verifyTurnstile).mockResolvedValue(true);
    const res = await SELF.fetch("https://example.com/api/freeplay-session", {
      method: "POST",
      headers: { "content-type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
      body: JSON.stringify({ turnstileToken: "tok" }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("trial_token=");
    expect(cookie).toContain("HttpOnly");
    expect((await res.json() as { tier: string }).tier).toBe("anon");
  });

  it("rejects with 403 when Turnstile fails", async () => {
    vi.mocked(verifyTurnstile).mockResolvedValue(false);
    const res = await SELF.fetch("https://example.com/api/freeplay-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turnstileToken: "bad" }),
    });
    expect(res.status).toBe(403);
    expect((await res.json() as { error: string }).error).toBe("TURNSTILE_FAILED");
  });

  it("rejects with 400 when token missing", async () => {
    const res = await SELF.fetch("https://example.com/api/freeplay-session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run freeplay`
Expected: FAIL — 라우트 없음(404) / 모듈 없음.

- [ ] **Step 3: 라우트 구현**

`workers/interview/src/routes/freeplay.ts`:

```ts
import { Hono } from "hono";
import { sign } from "../lib/token";
import { verifyTurnstile } from "../lib/turnstile";
import { AppError, type Env } from "../types";

const ANON_TOKEN_TTL_SEC = 86400;
const freeplay = new Hono<{ Bindings: Env }>();

freeplay.post("/api/freeplay-session", async (c) => {
  const body = await c.req
    .json<{ turnstileToken?: string }>()
    .catch(() => ({}) as { turnstileToken?: string });
  if (!body.turnstileToken) throw new AppError("VALIDATION_ERROR", 400, "turnstileToken이 필요합니다");

  const ip = c.req.header("CF-Connecting-IP") ?? "0.0.0.0";
  const ok = await verifyTurnstile(body.turnstileToken, c.env.TURNSTILE_SECRET, ip);
  if (!ok) throw new AppError("TURNSTILE_FAILED", 403, "봇 검증에 실패했습니다");

  const token = await sign(`anon:${ip}`, c.env.TOKEN_SIGNING_SECRET, ANON_TOKEN_TTL_SEC);
  c.header(
    "Set-Cookie",
    `trial_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${ANON_TOKEN_TTL_SEC}`,
  );
  return c.json({ tier: "anon", dailyRemaining: 5 });
});

export default freeplay;
```

- [ ] **Step 4: index.ts에 마운트**

`workers/interview/src/index.ts`에서 import 추가 후 라우트 등록:

```ts
import trial from "./routes/trial";
import freeplay from "./routes/freeplay";
import interview from "./routes/interview";
```
```ts
app.route("/", trial);
app.route("/", freeplay);
app.route("/", interview);
```

- [ ] **Step 5: 통과 확인**

Run: `npm test -- --run freeplay`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add workers/interview/src/routes/freeplay.ts workers/interview/test/freeplay.test.ts workers/interview/src/index.ts
git commit -F <임시파일>   # feat: 익명 freeplay 세션 라우트 추가(Turnstile 게이트)
```

### Task 4: 리뷰어 초대토큰 검증 + owner 가드

**Files:**
- Modify: `workers/interview/src/routes/trial.ts`
- Modify: `workers/interview/test/trial.test.ts`

**Interfaces:**
- Consumes: `verify`(lib/token), `getKey`, `getCounter`(lib/kv), `ReviewerKeyRecord`(Task 1).
- Produces: `POST /api/invite/verify {invite}` — 서명·미폐기·미만료 확인 후 `trial_token` 쿠키(초대토큰 재사용) 발급, `{tier:"reviewer", totalRemaining}` 반환. `/api/trial/verify`는 owner tier만 허용.

- [ ] **Step 1: 실패 테스트 추가**

`workers/interview/test/trial.test.ts` beforeAll에 리뷰어 레코드 추가 후 describe 블록 추가:

```ts
import { sign } from "../src/lib/token";
```
```ts
beforeAll(async () => {
  await env.KEYS.put(
    "guest-1",
    JSON.stringify({ key: "guest-1", tier: "owner", dailyLimit: 15, monthlyLimit: 50 }),
  );
  await env.KEYS.put(
    "rev-1",
    JSON.stringify({ key: "rev-1", tier: "reviewer", tag: "acme", totalLimit: 15, expiresAt: 4102444800, revoked: false }),
  );
  await env.KEYS.put(
    "rev-revoked",
    JSON.stringify({ key: "rev-revoked", tier: "reviewer", tag: "acme", totalLimit: 15, expiresAt: 4102444800, revoked: true }),
  );
});

describe("POST /api/invite/verify", () => {
  it("accepts a valid invite token and sets a cookie", async () => {
    const invite = await sign("rev-1", env.TOKEN_SIGNING_SECRET, 1814400); // 21d
    const res = await SELF.fetch("https://example.com/api/invite/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invite }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie") ?? "").toContain("trial_token=");
    const b = await res.json() as { tier: string; totalRemaining: number };
    expect(b.tier).toBe("reviewer");
    expect(b.totalRemaining).toBe(15);
  });

  it("rejects a revoked invite with 403", async () => {
    const invite = await sign("rev-revoked", env.TOKEN_SIGNING_SECRET, 1814400);
    const res = await SELF.fetch("https://example.com/api/invite/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invite }),
    });
    expect(res.status).toBe(403);
  });

  it("rejects a forged invite with 401", async () => {
    const invite = await sign("rev-1", "attacker-secret", 1814400);
    const res = await SELF.fetch("https://example.com/api/invite/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invite }),
    });
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run trial`
Expected: FAIL — `/api/invite/verify` 404.

- [ ] **Step 3: trial.ts 확장**

`workers/interview/src/routes/trial.ts`에서 import·핸들러 추가. `/api/trial/verify`에 owner 가드 추가:

```ts
import { Hono } from "hono";
import { getKey, getCounter } from "../lib/kv";
import { sign, verify } from "../lib/token";
import { AppError, type Env } from "../types";

const TOKEN_TTL_SEC = 86400;
const trial = new Hono<{ Bindings: Env }>();

trial.post("/api/trial/verify", async (c) => {
  const body = await c.req.json<{ key?: string }>().catch(() => ({}) as { key?: string });
  if (!body.key) throw new AppError("VALIDATION_ERROR", 400, "key가 필요합니다");

  const rec = await getKey(c.env, body.key);
  if (!rec || rec.tier !== "owner") throw new AppError("INVALID_KEY", 401, "유효하지 않은 키입니다");

  const token = await sign(rec.key, c.env.TOKEN_SIGNING_SECRET, TOKEN_TTL_SEC);
  c.header(
    "Set-Cookie",
    `trial_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL_SEC}`,
  );
  return c.json({ tier: rec.tier, dailyRemaining: rec.dailyLimit, monthlyRemaining: rec.monthlyLimit });
});

trial.post("/api/invite/verify", async (c) => {
  const body = await c.req.json<{ invite?: string }>().catch(() => ({}) as { invite?: string });
  if (!body.invite) throw new AppError("VALIDATION_ERROR", 400, "invite가 필요합니다");

  const keyId = await verify(body.invite, c.env.TOKEN_SIGNING_SECRET);
  if (!keyId) throw new AppError("INVALID_KEY", 401, "유효하지 않은 초대입니다");

  const rec = await getKey(c.env, keyId);
  if (!rec || rec.tier !== "reviewer") throw new AppError("INVALID_KEY", 401, "유효하지 않은 초대입니다");
  if (rec.revoked) throw new AppError("INVITE_REVOKED", 403, "폐기된 초대입니다");
  if (rec.expiresAt < Math.floor(Date.now() / 1000)) {
    throw new AppError("INVITE_EXPIRED", 403, "만료된 초대입니다");
  }

  // 초대토큰은 이미 서명·만료 포함 → 쿠키로 재사용
  c.header(
    "Set-Cookie",
    `trial_token=${body.invite}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL_SEC}`,
  );
  const used = await getCounter(c.env, `total:${keyId}`);
  return c.json({ tier: "reviewer", totalRemaining: Math.max(0, rec.totalLimit - used) });
});

export default trial;
```

- [ ] **Step 4: 통과 확인**

Run: `npm test -- --run trial`
Expected: PASS (기존 owner 3 + 리뷰어 3).

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/routes/trial.ts workers/interview/test/trial.test.ts
git commit -F <임시파일>   # feat: 리뷰어 초대토큰 검증 라우트 추가·owner verify 가드
```

### Task 5: rate-limit tier 분기

**Files:**
- Modify: `workers/interview/src/middleware/rate-limit.ts`
- Modify: `workers/interview/test/rate-limit.test.ts`

**Interfaces:**
- Consumes: `getKey`, `getCounter`, `incrCounter`(lib/kv), `ReviewerKeyRecord`(Task 1).
- Produces: `freeplayDayKey(ip, now): string`, `totalKey(key): string`. rate-limit이 key 접두사·tier로 분기: `anon:` → 일 5 / reviewer → 총 `totalLimit` + 폐기·만료 / owner → 일·월.

- [ ] **Step 1: 실패 테스트 추가**

`workers/interview/test/rate-limit.test.ts` beforeEach에 레코드 추가 + describe 추가:

```ts
await env.KEYS.put(
  "rev-lim",
  JSON.stringify({ key: "rev-lim", tier: "reviewer", tag: "acme", totalLimit: 2, expiresAt: 4102444800, revoked: false }),
);
await env.KEYS.put(
  "rev-exp",
  JSON.stringify({ key: "rev-exp", tier: "reviewer", tag: "acme", totalLimit: 15, expiresAt: 1, revoked: false }),
);
```
```ts
it("anon tier: blocks after 5 daily turns (경계값)", async () => {
  const app = appWithLimit("anon:9.9.9.9");
  for (let i = 0; i < 5; i++) {
    expect((await app.request("/turn", {}, env)).status).toBe(200);
  }
  expect((await app.request("/turn", {}, env)).status).toBe(429); // 6th
});

it("reviewer tier: blocks after totalLimit turns, no daily reset (경계값)", async () => {
  const app = appWithLimit("rev-lim");
  expect((await app.request("/turn", {}, env)).status).toBe(200); // 1/2
  expect((await app.request("/turn", {}, env)).status).toBe(200); // 2/2
  expect((await app.request("/turn", {}, env)).status).toBe(429); // 3rd
});

it("reviewer tier: rejects an expired invite with 403", async () => {
  const res = await appWithLimit("rev-exp").request("/turn", {}, env);
  expect(res.status).toBe(403);
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run rate-limit`
Expected: FAIL — anon/reviewer 분기 미구현.

- [ ] **Step 3: 미들웨어 분기 구현**

`workers/interview/src/middleware/rate-limit.ts` 교체:

```ts
import type { MiddlewareHandler } from "hono";
import { getKey, getCounter, incrCounter } from "../lib/kv";
import { AppError, type Env } from "../types";

const DAY_TTL = 86400;
const MONTH_TTL = 31 * 86400;
const TOTAL_TTL = 31 * 86400;
const ANON_DAILY_LIMIT = 5;

export function dayKey(key: string, now: Date): string {
  return `day:${key}:${now.toISOString().slice(0, 10)}`;
}
export function monthKey(key: string, now: Date): string {
  return `month:${key}:${now.toISOString().slice(0, 7)}`;
}
export function freeplayDayKey(ip: string, now: Date): string {
  return `freeplay:${ip}:${now.toISOString().slice(0, 10)}`;
}
export function totalKey(key: string): string {
  return `total:${key}`;
}

export const rateLimitMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const key = c.get("key");
  const now = new Date();

  // 익명 freeplay: IP 바운드 일 5턴
  if (key.startsWith("anon:")) {
    const ip = key.slice("anon:".length);
    const fKey = freeplayDayKey(ip, now);
    if ((await getCounter(c.env, fKey)) >= ANON_DAILY_LIMIT) {
      throw new AppError("RATE_LIMITED", 429, "무료 체험 일일 한도를 초과했습니다");
    }
    await incrCounter(c.env, fKey, DAY_TTL);
    await next();
    return;
  }

  const rec = await getKey(c.env, key);
  if (!rec) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  // 리뷰어: 총량 + 폐기·만료(사후 방어)
  if (rec.tier === "reviewer") {
    if (rec.revoked) throw new AppError("INVITE_REVOKED", 403, "폐기된 초대입니다");
    if (rec.expiresAt < Math.floor(now.getTime() / 1000)) {
      throw new AppError("INVITE_EXPIRED", 403, "만료된 초대입니다");
    }
    const tKey = totalKey(key);
    if ((await getCounter(c.env, tKey)) >= rec.totalLimit) {
      throw new AppError("RATE_LIMITED", 429, "초대 총 턴 한도를 초과했습니다");
    }
    await incrCounter(c.env, tKey, TOTAL_TTL);
    await next();
    return;
  }

  // owner: 일·월(기존)
  const dKey = dayKey(key, now);
  const mKey = monthKey(key, now);
  if ((await getCounter(c.env, dKey)) >= rec.dailyLimit) {
    throw new AppError("RATE_LIMITED", 429, "일일 턴 한도를 초과했습니다");
  }
  if ((await getCounter(c.env, mKey)) >= rec.monthlyLimit) {
    throw new AppError("RATE_LIMITED", 429, "월간 턴 한도를 초과했습니다");
  }
  await incrCounter(c.env, dKey, DAY_TTL);
  await incrCounter(c.env, mKey, MONTH_TTL);
  await next();
};
```

- [ ] **Step 4: 통과 확인**

Run: `npm test -- --run rate-limit`
Expected: PASS (owner 3 + anon 1 + reviewer 2).

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/middleware/rate-limit.ts workers/interview/test/rate-limit.test.ts
git commit -F <임시파일>   # feat: rate-limit을 anon/reviewer/owner 3-tier로 분기
```

### Task 6: 초대토큰 발급 스크립트 (mint-invite.mjs)

**Files:**
- Create: `workers/interview/scripts/mint-invite.mjs`

**Interfaces:**
- 실행: `TOKEN_SIGNING_SECRET=<secret> node scripts/mint-invite.mjs <회사태그> [일수]`
- 동작: keyId 생성 → KEYS KV에 reviewer 레코드 put(wrangler) → 토큰 서명(token.ts와 동일 HMAC) → 초대 URL 출력.
- Note: 서명 알고리즘은 `src/lib/token.ts`의 `sign`과 **바이트 동일**해야 한다(b64url, `key.exp.sig`).

- [ ] **Step 1: 스크립트 구현**

`workers/interview/scripts/mint-invite.mjs`:

```js
#!/usr/bin/env node
// 공고별 리뷰어 초대토큰 발급. TOKEN_SIGNING_SECRET는 wrangler secret과 동일 값을 환경변수로.
// 사용: TOKEN_SIGNING_SECRET=xxx node scripts/mint-invite.mjs <회사태그> [만료일수=21]
import { execFileSync } from "node:child_process";
import { webcrypto as crypto } from "node:crypto";

const tag = process.argv[2];
const days = Number(process.argv[3] ?? 21);
const secret = process.env.TOKEN_SIGNING_SECRET;
const totalLimit = Number(process.env.INVITE_TOTAL_LIMIT ?? 15);

if (!tag) { console.error("usage: mint-invite.mjs <회사태그> [일수]"); process.exit(1); }
if (!secret) { console.error("TOKEN_SIGNING_SECRET 환경변수가 필요합니다"); process.exit(1); }

const enc = new TextEncoder();
const b64url = (bytes) =>
  Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sign(key, ttlSec) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${b64url(enc.encode(key))}.${exp}`;
  const ck = await crypto.subtle.importKey("raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", ck, enc.encode(payload));
  return `${payload}.${b64url(new Uint8Array(sig))}`;
}

const keyId = crypto.randomUUID();
const ttlSec = days * 86400;
const rec = {
  key: keyId, tier: "reviewer", tag,
  totalLimit, expiresAt: Math.floor(Date.now() / 1000) + ttlSec, revoked: false,
};

// KEYS KV에 레코드 등록 (원격). --local 로컬 시뮬레이터에 넣으려면 KV_ARGS=--local
const kvArgs = (process.env.KV_ARGS ?? "").split(" ").filter(Boolean);
execFileSync("npx", ["wrangler", "kv", "key", "put", "--binding", "KEYS",
  keyId, JSON.stringify(rec), ...kvArgs], { stdio: "inherit" });

const token = await sign(keyId, ttlSec);
console.log(`\n초대 URL (지원서에 붙여넣기):`);
console.log(`https://blog.chan99k.dev/?invite=${token}`);
console.log(`\nkeyId=${keyId} tag=${tag} totalLimit=${totalLimit} expiresIn=${days}d`);
console.log(`폐기: npx wrangler kv key put --binding KEYS ${keyId} '<revoked:true 레코드>'`);
```

- [ ] **Step 2: 서명 정합성 수동 확인(선택, 프로비저닝 시)**

Run: `TOKEN_SIGNING_SECRET=test-signing-secret KV_ARGS=--local node scripts/mint-invite.mjs demo 21`
Expected: 초대 URL 출력. (KEYS 로컬 put은 wrangler 로컬 상태 필요 — 미배포 환경이면 put 실패해도 서명 로직은 검증됨. 실 등록은 프로비저닝 후.)

- [ ] **Step 3: Commit**

```bash
git add workers/interview/scripts/mint-invite.mjs
git commit -F <임시파일>   # feat: 리뷰어 초대토큰 발급 스크립트 추가
```

### Task 7: 프론트 keyStore 확장 + API 클라이언트

**Files:**
- Modify: `workers/interview/web/src/lib/keyStore.ts`
- Modify: `workers/interview/web/src/lib/keyStore.test.ts`
- Modify: `workers/interview/web/src/api/client.ts`
- Modify: `workers/interview/web/src/api/client.test.ts`

**Interfaces:**
- Produces (keyStore): `loadInvite(): string | null`, `saveInvite(token: string): void`, `clearInvite(): void` (owner용 loadKey/saveKey/clearKey는 유지).
- Produces (client): `verifyInvite(invite: string): Promise<{tier: string; totalRemaining: number}>`, `freeplaySession(turnstileToken: string): Promise<{tier: string; dailyRemaining: number}>`.

- [ ] **Step 1: keyStore 실패 테스트 추가**

`web/src/lib/keyStore.test.ts`에 추가(기존 loadKey/saveKey 패턴 따름):

```ts
import { loadInvite, saveInvite, clearInvite } from "./keyStore";

it("saves and loads an invite token", () => {
  saveInvite("inv-token");
  expect(loadInvite()).toBe("inv-token");
  clearInvite();
  expect(loadInvite()).toBeNull();
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run keyStore` (workers/interview/web)
Expected: FAIL — loadInvite 미정의.

- [ ] **Step 3: keyStore 구현 추가**

`web/src/lib/keyStore.ts` 하단에 추가(기존 `storage()` 재사용):

```ts
const INVITE_KEY = "interview_invite";

export function loadInvite(): string | null {
  return storage()?.getItem(INVITE_KEY) ?? null;
}
export function saveInvite(token: string): void {
  try { storage()?.setItem(INVITE_KEY, token); } catch { /* no-op */ }
}
export function clearInvite(): void {
  try { storage()?.removeItem(INVITE_KEY); } catch { /* no-op */ }
}
```

- [ ] **Step 4: client 실패 테스트 추가**

`web/src/api/client.test.ts`에 추가(기존 fetch 목킹 패턴 따름):

```ts
import { verifyInvite, freeplaySession } from "./client";

it("verifyInvite posts invite and returns tier", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ tier: "reviewer", totalRemaining: 15 }), { status: 200 })));
  const r = await verifyInvite("inv");
  expect(r.tier).toBe("reviewer");
});

it("freeplaySession posts turnstile token and returns tier", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ tier: "anon", dailyRemaining: 5 }), { status: 200 })));
  const r = await freeplaySession("tok");
  expect(r.tier).toBe("anon");
});
```
(파일 상단에 `import { vi } from "vitest"`가 없으면 추가, `afterEach(() => vi.unstubAllGlobals())` 확인.)

- [ ] **Step 5: 실패 확인**

Run: `npm test -- --run client`
Expected: FAIL — verifyInvite/freeplaySession 미정의.

- [ ] **Step 6: client 구현 추가**

`web/src/api/client.ts` 하단에 추가(기존 `verify`/`throwFromResponse` 패턴 따름):

```ts
export async function verifyInvite(
  invite: string,
): Promise<{ tier: string; totalRemaining: number }> {
  const res = await fetch(`${BASE}/api/invite/verify`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invite }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function freeplaySession(
  turnstileToken: string,
): Promise<{ tier: string; dailyRemaining: number }> {
  const res = await fetch(`${BASE}/api/freeplay-session`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ turnstileToken }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}
```

- [ ] **Step 7: 통과 확인**

Run: `npm test -- --run` (workers/interview/web)
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add workers/interview/web/src/lib/keyStore.ts workers/interview/web/src/lib/keyStore.test.ts workers/interview/web/src/api/client.ts workers/interview/web/src/api/client.test.ts
git commit -F <임시파일>   # feat: 프론트 초대토큰 저장·API 클라이언트 추가
```

### Task 8: 진입 결정 순수 함수 (entry.ts)

**Files:**
- Create: `workers/interview/web/src/lib/entry.ts`
- Create: `workers/interview/web/src/lib/entry.test.ts`

**Interfaces:**
- Produces: `parseInvite(search: string): string | null` — `?invite=<token>`에서 토큰 추출(없으면 null). App이 이 순수 함수를 소비(컴포넌트 테스트 없이 가드 로직 테스트 — frontend-testing.md의 RTL 보류 방침 준수).

- [ ] **Step 1: 실패 테스트 작성**

`web/src/lib/entry.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { parseInvite } from "./entry";

describe("parseInvite", () => {
  it("extracts the invite token from a query string", () => {
    expect(parseInvite("?invite=abc.123.def")).toBe("abc.123.def");
  });
  it("returns null when absent", () => {
    expect(parseInvite("?foo=bar")).toBeNull();
    expect(parseInvite("")).toBeNull();
  });
  it("returns null for an empty invite value", () => {
    expect(parseInvite("?invite=")).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npm test -- --run entry`
Expected: FAIL — parseInvite 미정의.

- [ ] **Step 3: 구현**

`web/src/lib/entry.ts`:

```ts
// URL query에서 리뷰어 초대토큰을 추출. App 진입 분기의 순수 판정부.
export function parseInvite(search: string): string | null {
  const v = new URLSearchParams(search).get("invite");
  return v && v.length > 0 ? v : null;
}
```

- [ ] **Step 4: 통과 확인**

Run: `npm test -- --run entry`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add workers/interview/web/src/lib/entry.ts workers/interview/web/src/lib/entry.test.ts
git commit -F <임시파일>   # feat: 진입 invite 파싱 순수 함수 추가
```

### Task 9: Freeplay 화면 + App 진입 재작성 + KeyGate 삭제

**Files:**
- Create: `workers/interview/web/src/screens/Freeplay.tsx`
- Modify: `workers/interview/web/src/App.tsx`
- Delete: `workers/interview/web/src/screens/KeyGate.tsx`

**Interfaces:**
- Consumes: `parseInvite`(Task 8), `loadKey/clearKey/loadInvite/saveInvite/clearInvite`(Task 7), `verify/verifyInvite/freeplaySession/createSession`(Task 7), `mapError/ApiError`(기존).
- 검증: 컴포넌트 단위 테스트는 도입하지 않는다(frontend-testing.md RTL 보류). 가드 로직은 Task 8 `parseInvite`로 커버, 나머지는 `npm run build`(tsc) 통과로 검증.

- [ ] **Step 1: Freeplay 화면 작성**

`workers/interview/web/src/screens/Freeplay.tsx` — KeyGate의 스타일 토큰(entry-frame, code-label, var(--*))을 계승:

```tsx
import { useEffect, useRef, useState } from "react";
import { freeplaySession, createSession, ApiError } from "../api/client";
import { mapError } from "../hooks/useInterview";

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void }) => void;
    };
  }
}

export function Freeplay({ onEnter }: { onEnter: (sessionId: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);

  async function start(turnstileToken: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await freeplaySession(turnstileToken);
      const { sessionId } = await createSession();
      onEnter(sessionId);
    } catch (err) {
      setError(err instanceof ApiError ? mapError(err) : "시작에 실패했습니다.");
      setBusy(false);
    }
  }

  useEffect(() => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.onload = () => {
      if (widgetRef.current && window.turnstile) {
        window.turnstile.render(widgetRef.current, {
          sitekey: SITE_KEY,
          callback: (token) => void start(token),
        });
      }
    };
    document.head.appendChild(script);
    return () => { script.remove(); };
    // start는 최초 렌더 클로저로 충분(busy 가드) — 의도적 1회 실행
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="entry-frame">
      <p className="code-label">{"// start_interview()"}</p>
      <h1 style={{ fontSize: 22, marginTop: 0, marginBottom: "0.5rem", fontFamily: "var(--font-body)", color: "var(--text-primary)" }}>
        AI 모의면접
      </h1>
      <p style={{ color: "var(--text-muted)", marginBottom: "1rem", fontSize: "0.875rem" }}>
        봇 확인 후 바로 시작됩니다. (무료 체험 · 하루 5턴)
      </p>
      <div ref={widgetRef} />
      {busy && <p style={{ color: "var(--text-muted)", marginTop: 12, fontSize: "0.875rem" }}>시작 중…</p>}
      {error && <p style={{ color: "var(--error)", marginTop: 12, fontSize: "0.875rem" }}>{error}</p>}
    </div>
  );
}
```

- [ ] **Step 2: App.tsx 진입 분기 재작성**

`workers/interview/web/src/App.tsx` 전체 교체:

```tsx
import { useState, useEffect } from "react";
import { Chat } from "./screens/Chat";
import { Freeplay } from "./screens/Freeplay";
import { loadKey, clearKey, loadInvite, saveInvite, clearInvite } from "./lib/keyStore";
import { parseInvite } from "./lib/entry";
import { verify, verifyInvite, createSession } from "./api/client";

type Phase = "checking" | "freeplay" | "chat";

function transitionTo(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
  if (doc.startViewTransition) doc.startViewTransition(update);
  else update();
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [sessionId, setSessionId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const urlInvite = parseInvite(window.location.search);
      const invite = urlInvite ?? loadInvite();
      const ownerKey = loadKey();
      try {
        if (invite) {
          await verifyInvite(invite);
          saveInvite(invite);
          if (urlInvite) history.replaceState(null, "", window.location.pathname);
        } else if (ownerKey) {
          await verify(ownerKey);
        } else {
          if (!cancelled) setPhase("freeplay");
          return;
        }
        const { sessionId } = await createSession();
        if (cancelled) return;
        setSessionId(sessionId);
        transitionTo(() => setPhase("chat"));
      } catch {
        clearInvite();
        clearKey();
        if (!cancelled) setPhase("freeplay");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (phase === "checking") {
    return (
      <div className="entry-frame">
        <p className="code-label">{"// start_interview()"}</p>
        <div style={{ fontSize: "1rem", lineHeight: 1.75, color: "var(--text-primary)" }}>
          AI 모의면접 준비 중…
        </div>
      </div>
    );
  }
  if (phase === "chat" && sessionId) return <Chat sessionId={sessionId} />;
  return (
    <Freeplay
      onEnter={(id) => {
        setSessionId(id);
        transitionTo(() => setPhase("chat"));
      }}
    />
  );
}
```

- [ ] **Step 3: KeyGate 삭제**

```bash
git rm workers/interview/web/src/screens/KeyGate.tsx
```
잔존 import 확인: `grep -rn "KeyGate" workers/interview/web/src` → 결과 없어야 함.

- [ ] **Step 4: 빌드·테스트 통과 확인**

Run: `npm run build` (workers/interview/web) — tsc + vite build
Run: `npm test -- --run` (workers/interview/web)
Expected: 빌드 PASS(타입 에러 0), 기존+신규 단위 테스트 PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/interview/web/src/screens/Freeplay.tsx workers/interview/web/src/App.tsx
git rm workers/interview/web/src/screens/KeyGate.tsx
git commit -F <임시파일>   # feat: 진입을 freeplay/invite/owner 3분기로 재작성·KeyGate 제거
```

### Task 10: 블로그 CTA에 ?invite 패스스루

**Files:**
- Modify: `src/components/InterviewCTA.tsx` (레포 루트)

**Interfaces:**
- 블로그 SSG 랜딩의 CTA가 `blog.chan99k.dev/?invite=<token>` 방문 시 토큰을 `interview.chan99k.dev/?invite=<token>`로 이어붙인다. `'use client'` 한정, 서버는 base href 렌더 후 클라이언트가 augment(SSG 불변, ADR-031).

- [ ] **Step 1: 클라이언트 컴포넌트로 전환**

`src/components/InterviewCTA.tsx` 교체:

```tsx
"use client";
import { useEffect, useState } from "react";

// 홈 Hero 아래 면접 진입 CTA. blog?invite=<token> 방문 시 토큰을 interview 오리진으로 이어붙인다.
// 크로스오리진(blog↔interview)이라 localStorage 공유 불가 — 토큰은 리다이렉트 URL로만 전달(ADR-033).
const BASE = "https://interview.chan99k.dev";

export default function InterviewCTA() {
  const [href, setHref] = useState(BASE);

  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (invite) setHref(`${BASE}/?invite=${encodeURIComponent(invite)}`);
  }, []);

  return (
    <section className="animate-fade-in animate-delay-1 mb-16">
      <a
        href={href}
        className="group block rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-8 shadow-sm transition-all duration-200 hover:border-[var(--accent)] hover:shadow-md"
        style={{ fontFamily: "var(--font-code)" }}
      >
        <p className="code-label mb-4">{"// start_interview()"}</p>
        <div className="flex items-center justify-between text-body">
          <span className="text-[var(--text-primary)]">AI 모의면접 시작하기</span>
          <span className="text-[var(--accent)] transition-transform group-hover:translate-x-1">
            →
          </span>
        </div>
      </a>
    </section>
  );
}
```

- [ ] **Step 2: 빌드 통과 확인**

Run: `npm run build` (레포 루트) — velite build && next build (SSG)
Expected: PASS. `output: 'export'` 유지, postbuild draft 누출 스모크 통과.

- [ ] **Step 3: Commit**

```bash
git add src/components/InterviewCTA.tsx
git commit -F <임시파일>   # feat: 블로그 면접 CTA에 invite 토큰 패스스루 추가
```

---

## Self-Review

**1. Spec coverage (설계문서 + ADR-033):**
- 익명 freeplay(IP 일5·Turnstile) → Task 2,3,5 ✓
- 리뷰어 초대토큰(총15 AND 21일·tag·폐기) → Task 1,4,5,6 ✓
- owner 유지(일20/월150) → Task 1,5(기존 경로) ✓
- Flow 1 크로스오리진 전달 → Task 8,9,10 ✓
- checking/KeyGate 제거 → Task 9 ✓
- 발급·추적·폐기 → Task 6 ✓
- 전역 15,000원 cap 불변 → budget.ts 미변경 ✓
- 세션 계약 불변 → interview.ts 미변경 ✓

**2. Placeholder scan:** 모든 코드 스텝에 실 코드 포함. `<임시파일>`은 커밋 절차 표기(git.md — 한국어 메시지는 Write 임시파일 후 `git commit -F`, 커밋 후 삭제)이지 미완성 표시가 아니다.

**3. Type consistency:** `KeyRecord` 유니온(Task 1) → rate-limit `rec.tier === "reviewer"` 내로잉(Task 5), trial `rec.tier !== "owner"`(Task 4) 일관. 쿠키 이름 `trial_token` 3-tier 공통. 카운터 헬퍼 `freeplayDayKey/totalKey`(Task 5)만 신규, `dayKey/monthKey` 유지. `verifyInvite/freeplaySession`(Task 7) 시그니처가 client·App·Freeplay에서 일치.

**미해결(비-차단, 배포/후속):**
- 5턴 소진 시 "리뷰어 링크/연락" 안내 카피는 MVP에서 백엔드 429 메시지("무료 체험 일일 한도를 초과했습니다")로 대체 — 별도 인라인 카피는 후속(YAGNI).
- 배포 전 프로비저닝(Turnstile 키·KV 실 ID·`VITE_TURNSTILE_SITE_KEY`·`wrangler secret put TURNSTILE_SECRET`)은 Preconditions 참조.
- 전환 퍼널 측정(토큰 tag 로그), owner 재방문 로딩 UX는 ADR-033 후속.

## Execution Handoff

로컬 구현+테스트는 프로비저닝 없이 가능(miniflare KV 시뮬레이션 + Turnstile 목킹). 실제 배포만 Preconditions 대기.

두 실행 옵션:
1. **Subagent-Driven (권장)** — 태스크별 신규 subagent + 태스크 리뷰 + 최종 리뷰
2. **Inline Execution** — 이 세션에서 executing-plans로 배치 실행
