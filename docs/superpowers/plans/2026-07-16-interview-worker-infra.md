# AI 면접 Worker 인프라 기초 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 블로그 SSG를 건드리지 않고 `workers/interview/`에 격리된 Cloudflare Worker를 세워, 인증 게이팅·rate limit·SSE 골격까지 콘텐츠 비의존 인프라를 완성한다.

**Architecture:** Hono 앱을 단일 Worker 엔트리로 두고, 인증(Cookie 서명 토큰)·rate limit(KV 턴 카운터)을 미들웨어로, trial/interview를 라우트로 분리한다. LLM 스트리밍은 stub streamer를 async iterable로 주입해 SSE 플럼빙만 검증하고, 실제 Sonnet 호출은 동일 seam에 후속 주입한다.

**Tech Stack:** Cloudflare Workers, Hono, Web Crypto(HMAC-SHA256), Workers KV, Vitest + @cloudflare/vitest-pool-workers, TypeScript.

## Global Constraints

- 블로그 SSG(`output: 'export'`, `next.config.ts`)·`src/**`·`content/**`를 수정하지 않는다. 모든 변경은 `workers/interview/` 하위에 격리.
- Worker는 별도 `package.json`을 가진다 — 루트 블로그 의존성에 Worker 의존성을 섞지 않는다.
- 커밋 메시지: Conventional Commits 1.0.0 — type 영문, subject 한국어, 마침표 없음. **Co-Authored-By 금지**. 한국어 메시지는 Write 도구로 임시 파일 작성 후 `git commit -F <file>` (UTF-8), 커밋 후 삭제.
- 시크릿 실값을 코드·커밋·테스트 픽스처에 포함하지 않는다. 로컬은 `.dev.vars`(gitignore), 프로덕션은 `wrangler secret`.
- 이번 슬라이스에서 실제 Claude API를 호출하지 않는다 — SSE source는 stub streamer. CI에서 실네트워크 호출 금지.
- LLM 모델 tier는 `sonnet` 단일 (ADR-024). Opus·2-tier·RAG·PostgreSQL·채점·페르소나는 비목표.
- 테스트 프레임워크는 Vitest + `@cloudflare/vitest-pool-workers` (Workers 런타임 실행), KV는 miniflare 시뮬레이터.
- 커밋 전 `workers/interview/`에서 `npm test` 그린 확인.

## 파일 구조

```
workers/interview/
├── src/
│   ├── index.ts              Hono 앱 진입점 (라우트·onError 등록, export default)
│   ├── types.ts              Env 바인딩·AppError·도메인 타입
│   ├── middleware/
│   │   ├── auth.ts           Cookie 토큰 검증 게이팅 (c.set('key'))
│   │   └── rate-limit.ts     턴 기반 일/월 한도
│   ├── routes/
│   │   ├── trial.ts          POST /api/trial/verify
│   │   └── interview.ts      POST /api/interview/sessions[, /:id/messages]
│   └── lib/
│       ├── token.ts          sign/verify (HMAC-SHA256)
│       ├── kv.ts             getKey/get·putSession/get·incrCounter
│       └── sse.ts            streamResponse + stubStreamer
├── test/
│   ├── token.test.ts
│   ├── kv.test.ts
│   ├── trial.test.ts
│   ├── auth.test.ts
│   ├── rate-limit.test.ts
│   ├── sse.test.ts
│   └── interview.test.ts
├── wrangler.toml
├── vitest.config.ts
├── tsconfig.json
├── package.json
└── .dev.vars.example
```

각 파일은 단일 책임을 가지며, `lib/*`는 순수 유닛(의존성 주입), `middleware/*`·`routes/*`는 Hono 컨텍스트를 통해 조립된다.

---

### Task 1: 스캐폴드 + Hono 앱 + 타입 에러 + 스모크 테스트

Worker 프로젝트를 세우고, 이후 모든 태스크가 던질 `AppError` 타입과 중앙 `onError` 핸들러를 갖춘 Hono 앱을 만든다. 스모크 테스트로 툴체인이 도는지 확인한다.

**Files:**
- Create: `workers/interview/package.json`
- Create: `workers/interview/tsconfig.json`
- Create: `workers/interview/wrangler.toml`
- Create: `workers/interview/vitest.config.ts`
- Create: `workers/interview/.dev.vars.example`
- Create: `workers/interview/src/types.ts`
- Create: `workers/interview/src/index.ts`
- Create: `workers/interview/test/smoke.test.ts`
- Modify: `.gitignore` (루트 — `.dev.vars` 추가)

**Interfaces:**
- Produces: `class AppError extends Error { code: string; status: number; details?: unknown }` in `src/types.ts`; `interface Env { KEYS: KVNamespace; SESSIONS: KVNamespace; COUNTERS: KVNamespace; TOKEN_SIGNING_SECRET: string; TRIAL_KEY_SEED: string }`; default export Hono app `new Hono<{ Bindings: Env }>()`.

- [ ] **Step 1: package.json 작성**

```json
{
  "name": "@chan99k/interview-worker",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler dev",
    "deploy": "wrangler deploy",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "hono": "^4.6.0"
  },
  "devDependencies": {
    "@cloudflare/vitest-pool-workers": "^0.5.0",
    "@cloudflare/workers-types": "^4.20240000.0",
    "typescript": "^5.6.0",
    "vitest": "~2.1.0",
    "wrangler": "^3.80.0"
  }
}
```

- [ ] **Step 2: tsconfig.json 작성**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types", "@cloudflare/vitest-pool-workers"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "verbatimModuleSyntax": true
  },
  "include": ["src", "test"]
}
```

- [ ] **Step 3: wrangler.toml 작성 (KV 바인딩 — 로컬/테스트는 miniflare가 시뮬레이션)**

```toml
name = "interview-worker"
main = "src/index.ts"
compatibility_date = "2024-11-01"

[[kv_namespaces]]
binding = "KEYS"
id = "placeholder_keys"

[[kv_namespaces]]
binding = "SESSIONS"
id = "placeholder_sessions"

[[kv_namespaces]]
binding = "COUNTERS"
id = "placeholder_counters"
```

- [ ] **Step 4: vitest.config.ts 작성**

```typescript
import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            TOKEN_SIGNING_SECRET: "test-signing-secret",
            TRIAL_KEY_SEED: "test-key-seed",
          },
        },
      },
    },
  },
});
```

- [ ] **Step 5: .dev.vars.example 작성 (실값 아님 — 커밋 가능한 예시)**

```
TOKEN_SIGNING_SECRET=change-me-local-only
TRIAL_KEY_SEED=change-me-local-only
```

- [ ] **Step 6: src/types.ts 작성**

```typescript
export interface Env {
  KEYS: KVNamespace;
  SESSIONS: KVNamespace;
  COUNTERS: KVNamespace;
  TOKEN_SIGNING_SECRET: string;
  TRIAL_KEY_SEED: string;
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export interface SessionState {
  sessionId: string;
  key: string;
  phase: number;
  turnCount: number;
  messages: { role: "user" | "assistant"; content: string }[];
  startedAt: string;
}
```

- [ ] **Step 7: src/index.ts 작성 (Hono 앱 + onError)**

```typescript
import { Hono } from "hono";
import { AppError, type Env } from "./types";

const app = new Hono<{ Bindings: Env }>();

app.get("/health", (c) => c.json({ ok: true }));

app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json(
      { error: err.code, message: err.message, details: err.details },
      err.status as never,
    );
  }
  return c.json({ error: "INTERNAL_ERROR", message: "서버 내부 오류" }, 500);
});

export default app;
```

- [ ] **Step 8: test/smoke.test.ts 작성 (실패 확인용)**

```typescript
import { SELF } from "cloudflare:test";
import { describe, it, expect } from "vitest";

describe("scaffold", () => {
  it("responds to /health", async () => {
    const res = await SELF.fetch("https://example.com/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("returns typed AppError JSON on 500", async () => {
    // onError는 이후 태스크에서 AppError를 던지는 라우트로 검증된다.
    // 여기서는 존재하지 않는 경로가 404 텍스트임만 확인 (골격 sanity).
    const res = await SELF.fetch("https://example.com/nope");
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 9: 의존성 설치 + 테스트 실행**

Run:
```bash
cd workers/interview && npm install && npm test
```
Expected: 2 tests PASS (`/health` 200, `/nope` 404).

- [ ] **Step 10: 루트 .gitignore에 .dev.vars 추가**

`.gitignore` 끝에 append (시크릿 + Worker 하위 node_modules — 루트 `/node_modules`는 루트만 무시하므로 명시 필요):
```
# Worker 로컬 시크릿 (실값 — 커밋 금지)
workers/*/.dev.vars
# Worker 하위 의존성
workers/*/node_modules
```

이 스텝은 Step 9(`npm install`) **전에** 적용해 node_modules가 추적되지 않게 한다.

- [ ] **Step 11: Commit**

한국어 메시지는 Write로 임시 파일 작성 후:
```bash
git add workers/interview .gitignore
git commit -F <msg-file>   # "feat: 면접 Worker 스캐폴드 및 Hono 앱 골격 추가"
```

---

### Task 2: token.ts — HMAC 서명 토큰 발급/검증

Cookie에 담길 서명 토큰을 만든다. 순수 함수 + secret 주입으로 독립 테스트한다. 위조·만료 거부가 인증 4계층의 1차 방어다.

**Files:**
- Create: `workers/interview/src/lib/token.ts`
- Test: `workers/interview/test/token.test.ts`

**Interfaces:**
- Produces: `sign(key: string, secret: string, ttlSec?: number): Promise<string>`; `verify(token: string, secret: string): Promise<string | null>` (유효 시 원본 key, 무효/만료/위조 시 null).

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect } from "vitest";
import { sign, verify } from "../src/lib/token";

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/token.test.ts`
Expected: FAIL — `sign`/`verify` not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecodeToString(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return decoder.decode(bytes);
}

async function hmac(payload: string, secret: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(payload));
  return b64urlEncode(new Uint8Array(sig));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sign(key: string, secret: string, ttlSec = 86400): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${b64urlEncode(encoder.encode(key))}.${exp}`;
  const sig = await hmac(payload, secret);
  return `${payload}.${sig}`;
}

export async function verify(token: string, secret: string): Promise<string | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [keyB64, expStr, sig] = parts;
  const expected = await hmac(`${keyB64}.${expStr}`, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null;
  try {
    return b64urlDecodeToString(keyB64);
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/token.test.ts`
Expected: 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/lib/token.ts workers/interview/test/token.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker 서명 토큰 발급·검증 추가"
```

---

### Task 3: kv.ts — KV 접근 래퍼 (keys / sessions / counters)

3개 네임스페이스 접근을 하나의 래퍼로 감싼다. 키 조회, 세션 get/put(TTL), 카운터 get/incr(TTL). 라우트·미들웨어가 KV를 직접 만지지 않게 해 테스트·변경을 국소화한다.

**Files:**
- Create: `workers/interview/src/lib/kv.ts`
- Test: `workers/interview/test/kv.test.ts`

**Interfaces:**
- Consumes: `Env`, `SessionState` from `../types`.
- Produces:
  - `interface KeyRecord { key: string; tier: "sonnet"; dailyLimit: number; monthlyLimit: number }`
  - `getKey(env: Env, key: string): Promise<KeyRecord | null>`
  - `getSession(env: Env, id: string): Promise<SessionState | null>`
  - `putSession(env: Env, s: SessionState, ttlSec?: number): Promise<void>`
  - `incrCounter(env: Env, name: string, ttlSec: number): Promise<number>` (증가 후 값 반환)
  - `getCounter(env: Env, name: string): Promise<number>`

- [ ] **Step 1: Write the failing test**

```typescript
import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { getKey, getSession, putSession, incrCounter, getCounter } from "../src/lib/kv";
import type { SessionState } from "../src/types";

describe("kv", () => {
  it("returns null for a missing key", async () => {
    expect(await getKey(env, "nope")).toBeNull();
  });

  it("reads a seeded key record", async () => {
    await env.KEYS.put(
      "admin-1",
      JSON.stringify({ key: "admin-1", tier: "sonnet", dailyLimit: 20, monthlyLimit: 150 }),
    );
    const rec = await getKey(env, "admin-1");
    expect(rec?.tier).toBe("sonnet");
    expect(rec?.dailyLimit).toBe(20);
  });

  it("round-trips a session", async () => {
    const s: SessionState = {
      sessionId: "s1", key: "admin-1", phase: 1, turnCount: 0, messages: [], startedAt: "t",
    };
    await putSession(env, s);
    expect((await getSession(env, "s1"))?.turnCount).toBe(0);
  });

  it("increments a counter from zero", async () => {
    expect(await incrCounter(env, "day:admin-1:2026-07-16", 86400)).toBe(1);
    expect(await incrCounter(env, "day:admin-1:2026-07-16", 86400)).toBe(2);
    expect(await getCounter(env, "day:admin-1:2026-07-16")).toBe(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/kv.test.ts`
Expected: FAIL — module `../src/lib/kv` not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
import type { Env, SessionState } from "../types";

export interface KeyRecord {
  key: string;
  tier: "sonnet";
  dailyLimit: number;
  monthlyLimit: number;
}

export async function getKey(env: Env, key: string): Promise<KeyRecord | null> {
  return env.KEYS.get<KeyRecord>(key, "json");
}

export async function getSession(env: Env, id: string): Promise<SessionState | null> {
  return env.SESSIONS.get<SessionState>(`sess:${id}`, "json");
}

export async function putSession(env: Env, s: SessionState, ttlSec = 3600): Promise<void> {
  await env.SESSIONS.put(`sess:${s.sessionId}`, JSON.stringify(s), { expirationTtl: ttlSec });
}

export async function getCounter(env: Env, name: string): Promise<number> {
  const v = await env.COUNTERS.get(name);
  return v ? Number(v) : 0;
}

export async function incrCounter(env: Env, name: string, ttlSec: number): Promise<number> {
  const next = (await getCounter(env, name)) + 1;
  await env.COUNTERS.put(name, String(next), { expirationTtl: ttlSec });
  return next;
}
```

> 주: `incrCounter`는 KV의 read-modify-write라 원자적이지 않다. 이번 슬라이스의 비용
> 통제 목적(단일 사용자 근사 카운팅)에는 충분하다. 정밀 원자성이 필요하면 후속에서
> Durable Objects로 교체 — 이번 범위 밖(YAGNI).

- [ ] **Step 4: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/kv.test.ts`
Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/lib/kv.ts workers/interview/test/kv.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker KV 접근 래퍼 추가"
```

---

### Task 4: trial 라우트 — POST /api/trial/verify

체험 키를 KV로 검증하고, 유효하면 서명 토큰을 httpOnly Cookie로 발급한다 (ADR-023 키 전달 경로). 무효 키는 401 `INVALID_KEY`.

**Files:**
- Create: `workers/interview/src/routes/trial.ts`
- Modify: `workers/interview/src/index.ts` (라우트 마운트)
- Test: `workers/interview/test/trial.test.ts`

**Interfaces:**
- Consumes: `getKey` from `../lib/kv`; `sign` from `../lib/token`; `AppError`, `Env` from `../types`.
- Produces: Hono 서브앱 default export `trial` — `POST /api/trial/verify`, body `{ key: string }`, 성공 시 `Set-Cookie: trial_token=...; HttpOnly; Secure; SameSite=Strict; Max-Age=86400` + JSON `{ tier, dailyRemaining, monthlyRemaining }`.

- [ ] **Step 1: Write the failing test**

```typescript
import { env, SELF } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";

beforeAll(async () => {
  await env.KEYS.put(
    "guest-1",
    JSON.stringify({ key: "guest-1", tier: "sonnet", dailyLimit: 15, monthlyLimit: 50 }),
  );
});

describe("POST /api/trial/verify", () => {
  it("accepts a valid key and sets an httpOnly cookie", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "guest-1" }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("trial_token=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect((await res.json() as { tier: string }).tier).toBe("sonnet");
  });

  it("rejects an unknown key with 401 INVALID_KEY", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: "does-not-exist" }),
    });
    expect(res.status).toBe(401);
    expect((await res.json() as { error: string }).error).toBe("INVALID_KEY");
  });

  it("rejects a missing key with 400 VALIDATION_ERROR", async () => {
    const res = await SELF.fetch("https://example.com/api/trial/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/trial.test.ts`
Expected: FAIL — route not mounted (404 or module missing).

- [ ] **Step 3: Write minimal implementation (routes/trial.ts)**

```typescript
import { Hono } from "hono";
import { getKey } from "../lib/kv";
import { sign } from "../lib/token";
import { AppError, type Env } from "../types";

const TOKEN_TTL_SEC = 86400;
const trial = new Hono<{ Bindings: Env }>();

trial.post("/api/trial/verify", async (c) => {
  const body = await c.req.json<{ key?: string }>().catch(() => ({}));
  if (!body.key) throw new AppError("VALIDATION_ERROR", 400, "key가 필요합니다");

  const rec = await getKey(c.env, body.key);
  if (!rec) throw new AppError("INVALID_KEY", 401, "유효하지 않은 키입니다");

  const token = await sign(rec.key, c.env.TOKEN_SIGNING_SECRET, TOKEN_TTL_SEC);
  c.header(
    "Set-Cookie",
    `trial_token=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TOKEN_TTL_SEC}`,
  );
  return c.json({ tier: rec.tier, dailyRemaining: rec.dailyLimit, monthlyRemaining: rec.monthlyLimit });
});

export default trial;
```

- [ ] **Step 4: index.ts에 마운트**

`src/index.ts`의 `app.get("/health", ...)` 아래에 추가:
```typescript
import trial from "./routes/trial";
// ...
app.route("/", trial);
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/trial.test.ts`
Expected: 3 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add workers/interview/src/routes/trial.ts workers/interview/src/index.ts workers/interview/test/trial.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker trial 키 검증·Cookie 발급 라우트 추가"
```

---

### Task 5: auth 미들웨어 — Cookie 토큰 게이팅

Cookie의 `trial_token`을 검증해 통과 시 `c.set("key", ...)`, 실패 시 401. trial 라우트가 발급한 토큰을 소비하는 반대편이다. 키 없음/위조/만료 각 거부 경로가 인증 4계층 검증의 핵심(backend-testing 1순위).

**Files:**
- Create: `workers/interview/src/middleware/auth.ts`
- Test: `workers/interview/test/auth.test.ts`

**Interfaces:**
- Consumes: `verify` from `../lib/token`; `AppError`, `Env` from `../types`.
- Produces: `authMiddleware`: Hono `MiddlewareHandler<{ Bindings: Env; Variables: { key: string } }>`. 통과 시 `c.get("key")`로 원본 키 노출; 실패 시 `AppError("INVALID_KEY", 401, ...)` throw.

- [ ] **Step 1: Write the failing test**

auth를 테스트하기 위한 임시 보호 라우트를 테스트 전용 워커로 두지 않고, 다음 Task 8에서 실제 `/messages`에 붙는다. 이 태스크는 미들웨어를 **직접 호출**하는 유닛 테스트로 검증한다.

```typescript
import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { authMiddleware } from "../src/middleware/auth";
import { sign } from "../src/lib/token";
import { AppError, type Env } from "../src/types";

function appWithAuth() {
  const app = new Hono<{ Bindings: Env; Variables: { key: string } }>();
  app.use("/guarded", authMiddleware);
  app.get("/guarded", (c) => c.json({ key: c.get("key") }));
  app.onError((e, c) =>
    e instanceof AppError ? c.json({ error: e.code }, e.status as never) : c.json({ error: "X" }, 500),
  );
  return app;
}

describe("authMiddleware", () => {
  it("passes with a valid cookie and exposes the key", async () => {
    const token = await sign("admin-1", env.TOKEN_SIGNING_SECRET);
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${token}` } },
      env,
    );
    expect(res.status).toBe(200);
    expect((await res.json() as { key: string }).key).toBe("admin-1");
  });

  it("rejects when no cookie is present (키 없음)", async () => {
    const res = await appWithAuth().request("/guarded", {}, env);
    expect(res.status).toBe(401);
  });

  it("rejects a forged token (위조)", async () => {
    const forged = await sign("admin-1", "attacker-secret");
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${forged}` } },
      env,
    );
    expect(res.status).toBe(401);
  });

  it("rejects an expired token (만료)", async () => {
    const expired = await sign("admin-1", env.TOKEN_SIGNING_SECRET, -1);
    const res = await appWithAuth().request(
      "/guarded",
      { headers: { cookie: `trial_token=${expired}` } },
      env,
    );
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/auth.test.ts`
Expected: FAIL — `../src/middleware/auth` not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
import type { MiddlewareHandler } from "hono";
import { verify } from "../lib/token";
import { AppError, type Env } from "../types";

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export const authMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const token = readCookie(c.req.header("cookie"), "trial_token");
  if (!token) throw new AppError("INVALID_KEY", 401, "인증 토큰이 없습니다");
  const key = await verify(token, c.env.TOKEN_SIGNING_SECRET);
  if (!key) throw new AppError("INVALID_KEY", 401, "인증 토큰이 유효하지 않습니다");
  c.set("key", key);
  await next();
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/auth.test.ts`
Expected: 4 tests PASS (통과·키없음·위조·만료).

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/middleware/auth.ts workers/interview/test/auth.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker Cookie 인증 미들웨어 추가"
```

---

### Task 6: rate-limit 미들웨어 — 턴 기반 일/월 한도

인증된 키의 일/월 턴 카운터를 KV로 증가시키고 한도 초과 시 429 (ADR-024). 경계값(정확히 한도에서 차단) 검증이 backend-testing 1순위.

**Files:**
- Create: `workers/interview/src/middleware/rate-limit.ts`
- Test: `workers/interview/test/rate-limit.test.ts`

**Interfaces:**
- Consumes: `getKey`, `getCounter`, `incrCounter` from `../lib/kv`; `AppError`, `Env` from `../types`.
- Produces: `rateLimitMiddleware`: Hono `MiddlewareHandler<{ Bindings: Env; Variables: { key: string } }>`. `c.get("key")`가 선행 설정돼 있어야 함(auth 뒤에 체인). 한도 도달 시 `AppError("RATE_LIMITED", 429, ...)`; 통과 시 일·월 카운터 증가.
- 날짜 키는 순수 포맷터 `dayKey(key: string, now: Date): string`(→ `"day:{key}:YYYY-MM-DD"`)·`monthKey(key: string, now: Date): string`(→ `"month:{key}:YYYY-MM"`)로 분리해 export, 미들웨어가 조립·비교에 사용한다.

- [ ] **Step 1: Write the failing test**

```typescript
import { env } from "cloudflare:test";
import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { rateLimitMiddleware } from "../src/middleware/rate-limit";
import { AppError, type Env } from "../src/types";

function appWithLimit(key: string) {
  const app = new Hono<{ Bindings: Env; Variables: { key: string } }>();
  app.use("/turn", async (c, next) => { c.set("key", key); await next(); });
  app.use("/turn", rateLimitMiddleware);
  app.get("/turn", (c) => c.json({ ok: true }));
  app.onError((e, c) =>
    e instanceof AppError ? c.json({ error: e.code }, e.status as never) : c.json({ error: "X" }, 500),
  );
  return app;
}

describe("rateLimitMiddleware", () => {
  beforeEach(async () => {
    await env.KEYS.put(
      "lim-1",
      JSON.stringify({ key: "lim-1", tier: "sonnet", dailyLimit: 2, monthlyLimit: 50 }),
    );
  });

  it("allows turns up to the daily limit then blocks (경계값)", async () => {
    const app = appWithLimit("lim-1");
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 1
    expect((await app.request("/turn", {}, env)).status).toBe(200); // 2
    const third = await app.request("/turn", {}, env);              // 3 > limit
    expect(third.status).toBe(429);
    expect((await third.json() as { error: string }).error).toBe("RATE_LIMITED");
  });

  it("rejects when the key record is missing", async () => {
    const res = await appWithLimit("ghost").request("/turn", {}, env);
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/rate-limit.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
import type { MiddlewareHandler } from "hono";
import { getKey, getCounter, incrCounter } from "../lib/kv";
import { AppError, type Env } from "../types";

const DAY_TTL = 86400;
const MONTH_TTL = 31 * 86400;

export function dayKey(key: string, now: Date): string {
  return `day:${key}:${now.toISOString().slice(0, 10)}`;
}
export function monthKey(key: string, now: Date): string {
  return `month:${key}:${now.toISOString().slice(0, 7)}`;
}

export const rateLimitMiddleware: MiddlewareHandler<{
  Bindings: Env;
  Variables: { key: string };
}> = async (c, next) => {
  const key = c.get("key");
  const rec = await getKey(c.env, key);
  if (!rec) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");

  const now = new Date();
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

- [ ] **Step 4: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/rate-limit.test.ts`
Expected: 2 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/middleware/rate-limit.ts workers/interview/test/rate-limit.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker 턴 기반 rate limit 미들웨어 추가"
```

---

### Task 7: sse.ts — SSE 스트림 골격 + stub streamer

`text/event-stream` 응답을 만드는 순수 유닛. source는 async iterable이라 stub이든 실 Claude든 동일 seam으로 주입된다. 이번엔 결정적 `stubStreamer`만 구현.

**Files:**
- Create: `workers/interview/src/lib/sse.ts`
- Test: `workers/interview/test/sse.test.ts`

**Interfaces:**
- Produces:
  - `stubStreamer(content: string): AsyncIterable<string>` — 입력을 공백 기준 청크로 쪼개 순차 방출 (결정적).
  - `streamResponse(source: AsyncIterable<string>, onFinish?: (full: string) => Promise<void>): Response` — 각 청크를 `data: {"type":"text","text":"..."}\n\n`로, 종료 시 `data: {"type":"finish","finishReason":"stop"}\n\n` 전송. 스트림 완료 후 `onFinish(누적텍스트)` 호출.

- [ ] **Step 1: Write the failing test**

```typescript
import { describe, it, expect } from "vitest";
import { stubStreamer, streamResponse } from "../src/lib/sse";

async function readAll(res: Response): Promise<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value);
  }
  return out;
}

describe("sse", () => {
  it("stubStreamer emits deterministic chunks", async () => {
    const chunks: string[] = [];
    for await (const ch of stubStreamer("hello world")) chunks.push(ch);
    expect(chunks).toEqual(["hello ", "world"]);
  });

  it("streamResponse frames chunks and a finish event", async () => {
    const res = streamResponse(stubStreamer("a b"));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const body = await readAll(res);
    expect(body).toContain('data: {"type":"text","text":"a "}');
    expect(body).toContain('data: {"type":"text","text":"b"}');
    expect(body).toContain('data: {"type":"finish","finishReason":"stop"}');
  });

  it("streamResponse calls onFinish with the full text", async () => {
    let captured = "";
    const res = streamResponse(stubStreamer("x y"), async (full) => { captured = full; });
    await readAll(res);
    expect(captured).toBe("x y");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/sse.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write minimal implementation**

```typescript
export async function* stubStreamer(content: string): AsyncIterable<string> {
  const words = content.split(" ");
  for (let i = 0; i < words.length; i++) {
    yield i < words.length - 1 ? words[i] + " " : words[i];
  }
}

export function streamResponse(
  source: AsyncIterable<string>,
  onFinish?: (full: string) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let full = "";
      for await (const chunk of source) {
        full += chunk;
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "text", text: chunk })}\n\n`),
        );
      }
      controller.enqueue(
        encoder.encode(`data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`),
      );
      controller.close();
      if (onFinish) await onFinish(full);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-accel-buffering": "no",
    },
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/sse.test.ts`
Expected: 3 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add workers/interview/src/lib/sse.ts workers/interview/test/sse.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker SSE 스트림 골격·stub streamer 추가"
```

---

### Task 8: interview 라우트 통합 — 세션 생성 + 메시지 스트림

인증·rate limit 미들웨어와 KV 세션·SSE 골격을 조립한다. 세션 생성 후, 인증+한도를 통과한 메시지가 stub SSE로 스트리밍되고 세션이 KV에 갱신된다. 이 태스크 완료 = DoD 충족.

**Files:**
- Create: `workers/interview/src/routes/interview.ts`
- Modify: `workers/interview/src/index.ts` (라우트 마운트)
- Test: `workers/interview/test/interview.test.ts`

**Interfaces:**
- Consumes: `authMiddleware`, `rateLimitMiddleware`; `getSession`, `putSession` from `../lib/kv`; `stubStreamer`, `streamResponse` from `../lib/sse`; `AppError`, `Env`, `SessionState` from `../types`.
- Produces: Hono 서브앱 default export `interview`:
  - `POST /api/interview/sessions` (auth) body `{ postSlugs?: string[]; mode?: "standard"|"deep" }` → 201 `{ sessionId, mode, phase, status:"active", createdAt }`. 세션을 KV에 저장.
  - `POST /api/interview/sessions/:id/messages` (auth → rateLimit) body `{ content: string }` → SSE. 세션 없으면 404 `SESSION_NOT_FOUND`. onFinish에서 assistant 메시지 push + turnCount++ + putSession.
- `sessionId` 생성은 `crypto.randomUUID()`.

- [ ] **Step 1: Write the failing test**

```typescript
import { env, SELF } from "cloudflare:test";
import { describe, it, expect, beforeAll } from "vitest";
import { sign } from "../src/lib/token";

let cookie: string;

beforeAll(async () => {
  await env.KEYS.put(
    "admin-1",
    JSON.stringify({ key: "admin-1", tier: "sonnet", dailyLimit: 20, monthlyLimit: 150 }),
  );
  cookie = `trial_token=${await sign("admin-1", env.TOKEN_SIGNING_SECRET)}`;
});

async function createSession(): Promise<string> {
  const res = await SELF.fetch("https://example.com/api/interview/sessions", {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ mode: "standard" }),
  });
  expect(res.status).toBe(201);
  return (await res.json() as { sessionId: string }).sessionId;
}

describe("interview routes", () => {
  it("creates a session for an authed key", async () => {
    const id = await createSession();
    expect(id).toBeTruthy();
  });

  it("rejects session creation without a cookie", async () => {
    const res = await SELF.fetch("https://example.com/api/interview/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "standard" }),
    });
    expect(res.status).toBe(401);
  });

  it("streams a stub SSE reply and updates the session", async () => {
    const id = await createSession();
    const res = await SELF.fetch(`https://example.com/api/interview/sessions/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "hello there" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    expect(text).toContain('"type":"finish"');
    // 세션 turnCount 갱신 확인
    const sess = await env.SESSIONS.get<{ turnCount: number }>(`sess:${id}`, "json");
    expect(sess?.turnCount).toBe(1);
  });

  it("returns 404 for messages to an unknown session", async () => {
    const res = await SELF.fetch("https://example.com/api/interview/sessions/nope/messages", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "hi" }),
    });
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd workers/interview && npx vitest run test/interview.test.ts`
Expected: FAIL — route not mounted.

- [ ] **Step 3: Write minimal implementation (routes/interview.ts)**

```typescript
import { Hono } from "hono";
import { authMiddleware } from "../middleware/auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { getSession, putSession } from "../lib/kv";
import { stubStreamer, streamResponse } from "../lib/sse";
import { AppError, type Env, type SessionState } from "../types";

const interview = new Hono<{ Bindings: Env; Variables: { key: string } }>();

interview.post("/api/interview/sessions", authMiddleware, async (c) => {
  const body = await c.req.json<{ postSlugs?: string[]; mode?: "standard" | "deep" }>().catch(() => ({}));
  const session: SessionState = {
    sessionId: crypto.randomUUID(),
    key: c.get("key"),
    phase: 1,
    turnCount: 0,
    messages: [],
    startedAt: new Date().toISOString(),
  };
  await putSession(c.env, session);
  return c.json(
    { sessionId: session.sessionId, mode: body.mode ?? "standard", phase: 1, status: "active", createdAt: session.startedAt },
    201,
  );
});

interview.post(
  "/api/interview/sessions/:id/messages",
  authMiddleware,
  rateLimitMiddleware,
  async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json<{ content?: string }>().catch(() => ({}));
    if (!body.content) throw new AppError("VALIDATION_ERROR", 400, "content가 필요합니다");

    const session = await getSession(c.env, id);
    if (!session) throw new AppError("SESSION_NOT_FOUND", 404, "세션을 찾을 수 없습니다");

    session.messages.push({ role: "user", content: body.content });

    // 이번 슬라이스: stub streamer. 후속에서 claudeStreamer(c.env, prompt)로 교체.
    return streamResponse(stubStreamer(body.content), async (full) => {
      session.messages.push({ role: "assistant", content: full });
      session.turnCount += 1;
      await putSession(c.env, session);
    });
  },
);

export default interview;
```

- [ ] **Step 4: index.ts에 마운트**

`src/index.ts`의 `app.route("/", trial);` 아래에 추가:
```typescript
import interview from "./routes/interview";
// ...
app.route("/", interview);
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd workers/interview && npx vitest run test/interview.test.ts`
Expected: 4 tests PASS.

- [ ] **Step 6: 전체 테스트 + 타입 체크**

Run: `cd workers/interview && npm test && npm run typecheck`
Expected: 전체 스위트 그린, 타입 오류 0.

- [ ] **Step 7: 수동 DoD 확인 (wrangler dev)**

Run: `cd workers/interview && npx wrangler dev`
로컬 KV에 테스트 키를 심고(`wrangler kv key put` 또는 대시보드) 다음을 확인:
1. `POST /api/trial/verify` 유효 키 → 200 + `Set-Cookie: trial_token=...`
2. 무효 키 → 401 `INVALID_KEY`
3. 발급 Cookie로 `POST /api/interview/sessions` → 201
4. `POST /api/interview/sessions/{id}/messages` → `text/event-stream` 스트리밍 + `finish` 이벤트

(수동 확인이라 자동 테스트 대상 아님 — DoD 게이트로만 사용)

- [ ] **Step 8: Commit**

```bash
git add workers/interview/src/routes/interview.ts workers/interview/src/index.ts workers/interview/test/interview.test.ts
git commit -F <msg-file>   # "feat: 면접 Worker 세션·메시지 SSE 라우트 통합"
```

---

## 완료 정의 (DoD) 체크리스트

- [ ] `workers/interview/`에서 `npm test` 전체 그린 (7개 테스트 파일)
- [ ] 인증 4계층 거부 경로(키 없음·위조·만료) 테스트 통과 (auth.test.ts)
- [ ] rate limit 경계값(정확히 한도에서 429) 테스트 통과 (rate-limit.test.ts)
- [ ] `wrangler dev`로 trial→세션→메시지 SSE 수동 흐름 확인
- [ ] `.dev.vars` gitignore, 시크릿 실값 커밋·픽스처 미포함
- [ ] 블로그 SSG(`src/**`·`content/**`·`next.config.ts`) 무변경

## 향후 (이 계획 이후)

- `claudeStreamer(env, prompt): AsyncIterable<string>`을 `streamResponse` seam에 주입 → 실제 Sonnet 연결 + 전체 글 컨텍스트 주입 (글 5편 이후 품질 검증)
- 4-phase 프롬프트 로직·질문 풀(SOUL.md), 채점·페르소나(미확정), 클라이언트 위젯
- 프로덕션 배포: `wrangler secret put`, `blog.chan99k.dev/api/*` 라우트 바인딩
