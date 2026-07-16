# AI 면접 Worker — 인프라 기초 설계

- 상태: 승인됨 (2026-07-16)
- 범위: Phase 2 MVP 중 **콘텐츠 비의존 인프라 슬라이스**
- 근거 ADR: ADR-023(인증)·ADR-024(비용)·ADR-031(SSG 격리)·ADR-028(벤더 이탈)
- 관련 문서: `AI_INTERVIEW_SYSTEM.md`, `API_DESIGN.md` (2026-07-16 정합화 판본)

## 배경 및 결정 맥락

AI 자가 면접 기능의 실제 구현을 시작한다. 정식 진입 게이트(발행 글 5편, 현재 1편)를
사용자 판단으로 우회하되, **콘텐츠 품질에 의존하지 않는 인프라 계층 먼저** 구축한다.
면접 품질(꼬리질문·글 인용)은 발행 글이 쌓여야 검증 가능하므로, 이번 슬라이스는
글이 5편이 됐을 때 프롬프트/컨텍스트만 얹으면 되는 상태를 만드는 것이 목적이다.

블로그는 순수 SSG(`output: 'export'`, ADR-031)이며, 이 결정을 바꾸지 않는다.
면접 백엔드는 Cloudflare Worker로 완전히 격리한다.

### 확정된 선택 (브레인스토밍 Q&A)

| 결정 | 선택 | 근거 |
|------|------|------|
| 목표 종착점 | 인프라 기초 (스캐폴드 + 인증 + rate limit + SSE 골격) | 콘텐츠 비의존 실질 진전 |
| 코드 위치 | 같은 레포 내 `workers/interview/` 모노레포 격리 | 설계 문서·ADR과 맥락 응집, 배포는 분리 |
| HTTP·LLM 스택 | Hono + Anthropic 직접 fetch | 의존성 최소, 전 계층 제어/테스트 용이 |
| SSE 출처 | stub streamer + 어댑터 seam (실 Sonnet 미연결) | 비용·API키 없이 플럼빙 검증 |

## 목표 / 비목표

**목표 (이번 슬라이스)**
- `workers/interview/` 스캐폴드 (wrangler·package.json·tsconfig·Vitest)
- 인증 게이팅: `POST /api/trial/verify` + Cookie 토큰 + 4계층 방어 (ADR-023)
- 턴 기반 rate limit 미들웨어 (일/월 한도, ADR-024)
- 세션 생성 + 메시지 SSE 골격 (stub streamer)
- Vitest: 인증 4계층 · rate limit 경계 그린

**비목표 (후속)**
- 실제 Sonnet 호출 / 4-phase 프롬프트 / 질문 풀 / 전체 글 컨텍스트 주입
- 채점 · 페르소나 · 가중치 하네스 (미확정 영역)
- RAG · 2-tier 다이내믹 모델 · PostgreSQL · 조회수 (Phase 3 또는 별도)
- `next.config.ts` / 블로그 SSG 변경

## 레포 구조

```
chan99k-blog/  (레포 루트)
├── src/, content/, next.config.ts   ← 블로그 SSG (불변)
├── package.json                      ← 블로그 의존성 (Worker와 분리)
│
└── workers/interview/                ← 신규: 격리된 면접 Worker
    ├── src/
    │   ├── index.ts                  Hono 앱 진입점 (라우트·onError 등록)
    │   ├── middleware/
    │   │   ├── auth.ts               Cookie 토큰 검증 (ADR-023)
    │   │   └── rate-limit.ts         턴 기반 일/월 한도 (ADR-024)
    │   ├── routes/
    │   │   ├── trial.ts              POST /api/trial/verify
    │   │   └── interview.ts          POST /sessions, /sessions/:id/messages
    │   ├── lib/
    │   │   ├── token.ts              HMAC 서명 토큰 (Web Crypto)
    │   │   ├── kv.ts                 KV 래퍼 (keys/sessions/counters)
    │   │   └── sse.ts                SSE 스트림 골격 (stub streamer + seam)
    │   └── types.ts                  Env 바인딩·도메인 타입
    ├── test/                         Vitest + @cloudflare/vitest-pool-workers
    ├── wrangler.toml                 KV 바인딩·라우트·환경
    ├── package.json                  Hono 등 Worker 전용 의존성
    └── tsconfig.json
```

**격리 보장**
- 블로그 `package.json`·빌드에 Worker 의존성이 섞이지 않는다 (별도 package.json).
- 블로그 `npm run build`(velite+next)와 Worker 빌드/배포가 완전 분리된다.
- Worker는 `wrangler`로 배포하여 `blog.chan99k.dev/api/*` 라우트에 바인딩한다 —
  같은 사이트여야 `SameSite=Strict` Cookie가 성립한다 (ADR-023).
- 시크릿은 로컬 `.dev.vars`(gitignore), 프로덕션 `wrangler secret`.

## 컴포넌트 (독립 테스트 단위)

각 유닛은 단일 책임 + 명시적 인터페이스 + 의존성 주입.

| 유닛 | 하는 일 | 인터페이스 | 의존 |
|---|---|---|---|
| `lib/token.ts` | HMAC 서명 토큰 발급/검증 | `sign(key, secret)→token` · `verify(token, secret)→key\|null` | Web Crypto SubtleCrypto, secret 주입 |
| `lib/kv.ts` | 3 네임스페이스 접근 래퍼 | `getKey(id)` · `getSession/putSession(ttl)` · `getCounter/incrCounter` | KV 바인딩 주입 |
| `middleware/auth.ts` | Cookie 토큰 검증 게이팅 | Hono 미들웨어 → `c.set('key')` or 401 | token, kv |
| `middleware/rate-limit.ts` | 턴 기반 일/월 한도 | Hono 미들웨어 → 통과+증가 or 429 | kv (counters) |
| `routes/trial.ts` | 키 검증 → 토큰 발급 | `POST /api/trial/verify` → Set-Cookie | token, kv |
| `routes/interview.ts` | 세션 생성·메시지 스트림 | `POST /sessions` · `/sessions/:id/messages` | kv, sse, auth+rateLimit 미들웨어 |
| `lib/sse.ts` | SSE 스트림 골격 | `streamResponse(source)` → `text/event-stream` | 없음 (source는 async iterable) |

**어댑터 seam**: `sse.streamResponse(source)`의 `source`는 async iterable이다.
이번 구현은 `stubStreamer(content)`(결정적 더미 토큰 방출)를 주입한다. 실제 Sonnet은
후속에서 `claudeStreamer(key, prompt)`를 같은 자리에 주입한다 — SSE 플럼빙·onFinish
로직은 재작성 없이 재사용된다.

## 데이터 흐름

**인증 (ADR-023)**
```
POST /api/trial/verify { key }
  → kv.getKey(key)         유효?  ──no──→ 401 INVALID_KEY
  → token.sign(key)
  → Set-Cookie: trial_token=<token>; HttpOnly; Secure; SameSite=Strict; Max-Age=TTL
  → 200 { tier, dailyRemaining, monthlyRemaining }
```

**메시지 (골격)**
```
POST /api/interview/sessions/:id/messages { content }
  → auth 미들웨어:     Cookie token.verify  ──fail──→ 401 INVALID_KEY
  → rateLimit 미들웨어: kv 일/월 카운터 한도  ──over──→ 429 RATE_LIMITED
  → kv.getSession(id)                        ──none──→ 404 SESSION_NOT_FOUND
  → sse.streamResponse(stubStreamer(content))   ← 이번엔 stub
  → onFinish: 세션 messages 갱신 + turnCount++ → kv.putSession(ttl)
```

## 상태 모델 (무DB, Workers KV)

| 네임스페이스 | 키 | 값 |
|---|---|---|
| `KEYS` | `{key}` | `{ key, tier:'sonnet', dailyLimit, monthlyLimit }` |
| `SESSIONS` | `sess:{id}` | `{ sessionId, key, phase, turnCount, messages[], startedAt }` (TTL) |
| `COUNTERS` | `day:{key}:{YYYY-MM-DD}` · `month:{key}:{YYYY-MM}` | 턴 카운트 (TTL로 리셋 경계) |

세션은 TTL로 자동 만료시켜 영구 저장을 피한다. PostgreSQL 도입은 Phase 3 (ADR-027).

## 에러 처리

Hono `onError`로 중앙 집중. 모든 응답 `{ error, message, details? }` (API_DESIGN.md).

| 코드 | HTTP | 발생 지점 |
|---|---|---|
| `INVALID_KEY` | 401 | trial 키 무효/만료, Cookie 토큰 검증 실패 |
| `SESSION_NOT_FOUND` | 404 | KV 세션 없음 (TTL 만료 포함) |
| `SESSION_FINISHED` | 409 | 종료된 세션에 메시지 |
| `RATE_LIMITED` | 429 | 일/월 턴 한도 초과 |
| `VALIDATION_ERROR` | 400 | body 스키마 위반 |
| `INTERNAL_ERROR` | 500 | 미포착 예외 |

`LLM_UNAVAILABLE`(503)은 실제 Sonnet 연결 시 추가 (이번 골격 미포함).

## 테스트 (backend-testing.md)

- 프레임워크: **Vitest + `@cloudflare/vitest-pool-workers`** (Workers 런타임 실행),
  KV는 로컬 시뮬레이터.
- 1순위 (규칙 명시):
  1. **인증 게이팅 4계층** — 키 없음 / 만료 / 위조 각 거부 경로 독립 검증
  2. **rate limit 경계값** — 한도 도달 차단, 카운터 리셋 경계(일/월 TTL)
- `token.ts` · `kv.ts` 순수 유닛 테스트 (secret/KV 주입).
- **Claude 실호출 테스트 없음** — stub streamer라 CI 비용 0 (규칙: 실네트워크 호출
  금지). SSE 골격은 stub 출력의 이벤트 포맷·onFinish KV 갱신을 검증.
- 시크릿 실값은 테스트 픽스처에 미포함 — 더미 secret 주입.

## 시크릿

| 시크릿 | 로컬 | 프로덕션 | 이번 사용 |
|---|---|---|---|
| `TOKEN_SIGNING_SECRET` | `.dev.vars` | `wrangler secret` | 사용 |
| `TRIAL_KEY_SEED` | `.dev.vars` | `wrangler secret` | 사용 (키 발급) |
| `ANTHROPIC_API_KEY` | — | — | **미사용** (실 호출 붙일 때) |

`.dev.vars`는 gitignore. 코드·커밋에 시크릿 실값 미포함 (backend.md).

## 완료 정의 (DoD)

1. `wrangler dev`로 Worker 기동
2. `/api/trial/verify`가 유효/무효 키를 200/401로 가르고 Cookie 발급
3. 인증 + rate limit 미들웨어를 통과한 `/messages`가 stub SSE를 스트리밍
4. Vitest로 인증 4계층 · rate limit 경계 그린 (ClI 비용 0)

## 향후 (이 슬라이스 이후)

- `claudeStreamer` 어댑터로 실제 Sonnet 연결 + 전체 글 컨텍스트 주입 (글 5편 이후 품질 검증)
- 4-phase 프롬프트 로직 · 질문 풀 큐레이션 (SOUL.md)
- 채점 · 페르소나 (미확정 영역, Phase 2 착수 시 결정)
- 클라이언트 위젯 (블로그 랜딩의 면접 진입 UI)
