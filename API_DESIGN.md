# API 설계 문서

chan99k's 블로그 API 스펙.
블로그(`blog.chan99k.dev`)는 **순수 SSG**(`output: 'export'`, ADR-031)이며,
동적 기능은 **Cloudflare Worker** 레이어에서 처리한다. Next.js Route Handler는
빌드타임 정적 생성만 가능하므로 런타임 API의 주체가 아니다.

> **정합화 이력 (2026-07-16)** — 이 문서는 2026-06-08 원안을 확정 ADR-023~031 및
> Phase 2/3 재분류(ADR-026 후속, 2026-07-10) 기준으로 재작성한 판본이다.
> 폐기된 원안 전제(Next.js Route Handler + Edge Runtime + ISR / Supabase JWT /
> claude-opus-4-5 / RAG·임베딩 내부 API / PostgreSQL 저장 / 블로그 콘텐츠 REST API)는
> 아래 본문에서 확정 결정으로 대체했다. 각 엔드포인트는 **위상 라벨**(확정 MVP /
> 미확정 / Phase 3)로 확신 레벨을 명시한다. 시스템 설계는 `AI_INTERVIEW_SYSTEM.md`,
> 결정 근거 원문은 `ADR.md`를 SSOT로 참조한다.

---

## 배포 경계 — SSG는 API를 갖지 않는다

| 레이어 | 담당 | 근거 |
|--------|------|------|
| 블로그 렌더링 | SSG 정적 파일 (Cloudflare Pages) — **런타임 API 없음** | ADR-031 |
| 동적 기능 (면접·조회수) | Cloudflare Worker (`blog.chan99k.dev` 라우트 바인딩) | ADR-023, backend.md |
| Phase 3 독립 SaaS | `interview.chan99k.dev` 서브도메인 | ADR-026 |

**핵심 귀결**: 블로그 목록·단건·태그·검색은 SSG가 정적으로 제공하므로 **콘텐츠 REST
API가 불필요**하다. 런타임 동적 수요는 (1) AI 면접, (2) 조회수 두 가지뿐이다.
원안의 `GET /api/posts`, `/api/posts/[slug]`, `/api/tags` 등은 폐기됐다.

---

## 기술 결정 요약

| 항목 | 선택 | 이유 |
|------|------|------|
| 런타임 | Cloudflare Worker | SSG에 서버 없음, Worker가 동적 레이어 (ADR-031) |
| 스트리밍 | SSE (Server-Sent Events) | Workers WebSocket은 Durable Objects 필요 (비용/복잡도 과다) |
| LLM (MVP) | Claude **Sonnet 단일** | 비용 통제 우선, 2-tier는 Phase 3 (ADR-024) |
| 인증 | 키 기반 게이팅 + httpOnly Cookie + Worker KV | SSG 유지, DB 미도입 (ADR-023) |
| 상태 저장 (MVP) | Worker KV (무DB) | 세션·키 KV로 충분, PostgreSQL은 Phase 3 (ADR-027) |
| 면접 컨텍스트 (MVP) | 전체 블로그 글 직접 주입 | 글 30편 미만은 RAG 불필요 (ADR-026) |

---

## 엔드포인트 목록 (위상별)

```
── 인증 (Phase 2 MVP, ADR-023) ─────────────────────
POST /api/trial/verify                     -- 체험 키 검증 + Cookie 설정

── AI 모의면접 (Phase 2 MVP) ───────────────────────
POST /api/interview/sessions               -- 세션 생성
POST /api/interview/sessions/[id]/messages -- 메시지 전송 (SSE)

── AI 모의면접 (미확정 — 채점 포함 범위 미정) ──────
POST /api/interview/sessions/[id]/finish   -- 세션 종료 + 채점 요청
GET  /api/interview/sessions/[id]/score    -- 채점 결과 폴링
GET  /api/interview/personas               -- 페르소나 목록 (MVP는 단일 페르소나)

── 조회수 (Phase 2 — 조회수 시스템) ────────────────
GET  /api/posts/[slug]/views               -- 조회수 조회
POST /api/posts/[slug]/views               -- 조회수 증가

── 임베딩 파이프라인 (Phase 3, ADR-026) ────────────
POST /api/internal/embeddings/generate     -- 포스팅 임베딩 생성 (Vectorize)
POST /api/internal/embeddings/reindex      -- 전체 재인덱싱

── 폐기 (SSG 정적 제공으로 불필요) ─────────────────
GET  /api/posts        · /api/posts/[slug]
GET  /api/tags         · /api/search (빌드타임 인덱스 + 클라 fuse.js로 대체)
```

> **검색(Cmd+K)**: 서버 API가 아니라 빌드타임 생성 인덱스 + 클라이언트 fuse.js로
> 구현한다 (SSG 정합). 포스트 10편 이후 착수 예정 (prd.yaml Phase 2, 현재 미착수).

---

# Phase 2 MVP API (확정)

## 인증 — POST /api/trial/verify (ADR-023)

체험 키를 검증하고 httpOnly Cookie를 설정한다. Cookie 설정 주체는 정적 페이지가
아니라 Worker다. 상세 플로우·4계층 방어는 `AI_INTERVIEW_SYSTEM.md` 인증 섹션 참조.

**Request Body**

```json
{ "key": "trial-abc-123" }
```

**Response 200** — 유효 키. `Set-Cookie` 헤더로 토큰 발급.

```
Set-Cookie: trial_token=<서명 토큰>; HttpOnly; Secure; SameSite=Strict; Max-Age=<TTL>
```

```json
{ "tier": "sonnet", "dailyRemaining": 20, "monthlyRemaining": 150 }
```

**Error Responses**

| 상태 | 코드 | 설명 |
|------|------|------|
| 401 | `INVALID_KEY` | KV에 없거나 만료된 키 |
| 429 | `RATE_LIMITED` | 키별 한도 초과 (ADR-024) |

---

## AI 면접 — 세션 생성 (POST /api/interview/sessions)

**Request Body** (MVP: 단일 페르소나 — `personaId`·`weights`는 미확정 다중
페르소나/채점 도입 시 활성화)

```json
{
  "postSlugs": ["spring-idempotency-design"],
  "mode": "standard"
}
```

`mode`: `standard`(30분·6~8턴) | `deep`(60분·12~15턴). `postSlugs` 생략 시 전체
발행 글을 컨텍스트로 사용 (글 30편 미만, ADR-026).

**Response 201**

```json
{
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "mode": "standard",
  "phase": 1,
  "status": "active",
  "createdAt": "2026-07-16T10:00:00Z"
}
```

세션 상태는 Worker KV에 TTL과 함께 저장한다 (무DB, ADR-023).

---

## AI 면접 — 메시지 전송 (POST /api/interview/sessions/[id]/messages)

메시지 전송 + SSE 스트리밍 응답. Worker가 Cookie 토큰 검증 → rate limit 체크 →
Claude Sonnet 스트리밍 → KV 세션 갱신 순으로 처리한다.

**Request Body**

```json
{ "content": "Redis AOP를 사용한 이유는 관심사 분리를 위해서입니다..." }
```

**Response**: `text/event-stream` (SSE)

```
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no

data: {"type":"text","text":"그렇다면 Redis가 다운됐을 때 "}
data: {"type":"text","text":"멱등성이 깨지는 상황을 테스트해보셨나요?"}
data: {"type":"finish","finishReason":"stop"}
```

**서버 구현 (Cloudflare Worker — 의사코드)**

```typescript
// MVP: Sonnet 단일 + 전체 글 컨텍스트 직접 주입 (RAG 없음)
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    // 1. 인증 — Cookie 토큰 검증 (ADR-023)
    const auth = await verifyTrialCookie(req, env.KV);
    if (!auth.ok) return json(401, { error: 'INVALID_KEY' });

    // 2. rate limit — 키별 일/월 턴 한도 (ADR-024)
    const limit = await checkTurnLimit(auth.key, env.KV);
    if (!limit.ok) return json(429, { error: 'RATE_LIMITED' });

    // 3. 컨텍스트 구성 — 무DB, KV 세션 + 전체 글 (RAG는 Phase 3)
    const session = await env.KV.get(`sess:${sessionId}`, 'json');
    const persona = await loadPersona();               // MVP: 단일 SOUL.md
    const posts   = await loadPublishedPosts(session.postSlugs); // 전체 글 주입

    // 4. Sonnet 스트리밍 (2-tier Opus 분기는 Phase 3)
    const result = streamText({
      model: anthropic('claude-sonnet-4-6'),
      system: buildSystemPrompt(persona, posts, session.phase),
      messages: session.messages,
      onFinish: async ({ text }) => {
        session.messages.push({ role: 'assistant', content: text });
        session.turnCount += 1;
        await env.KV.put(`sess:${sessionId}`, JSON.stringify(session),
                         { expirationTtl: SESSION_TTL });  // KV 저장 (무DB)
      },
    });
    return result.toTextStreamResponse();
  },
};
```

> 원안의 `runtime = 'edge'` Next.js Route Handler / `claude-opus-4-5` /
> `retrieveRelevantChunks`(RAG) / `saveMessage`(DB)는 위 Worker + Sonnet +
> KV 구조로 대체됐다.

**Error Responses**

| 상태 | 코드 | 설명 |
|------|------|------|
| 401 | `INVALID_KEY` | Cookie 토큰 무효/만료 |
| 404 | `SESSION_NOT_FOUND` | 세션 없음 (TTL 만료 포함) |
| 409 | `SESSION_FINISHED` | 이미 종료된 세션 |
| 429 | `RATE_LIMITED` | 턴 한도 초과 (ADR-024) |
| 503 | `LLM_UNAVAILABLE` | Claude API 응답 없음 |

---

# 미확정 — 채점 · 페르소나 API

> **위상 라벨: 미확정.** 다중 에이전트 채점·다중 페르소나의 MVP 포함 범위는 Phase 2
> 착수 시 결정한다 (ADR-026 후속 재분류). 아래 스펙은 설계 보존용이며, 실제 구현은
> Phase 3(채점 하네스·DB)와 함께일 가능성이 높다.

### POST /api/interview/sessions/[id]/finish

세션 종료 + 채점 비동기 시작.

**Response 202** (Accepted)

```json
{
  "sessionId": "550e8400-...",
  "status": "scoring",
  "estimatedSeconds": 30
}
```

### GET /api/interview/sessions/[id]/score

채점 결과 폴링. 완료 전에는 `scoring` 상태 반환.

```json
{
  "status": "done",
  "totalScore": 72.4,
  "scores": [
    {
      "agentName": "기술 정확성",
      "rawScore": 80.0, "weight": 0.30, "weightedScore": 24.0,
      "feedback": "멱등성 3계층 구조는 정확하나 Redis 장애 시 폴백 전략 누락"
    }
  ],
  "overallFeedback": "정확성은 양호하나 장애 시나리오·대안 설계 보완 필요",
  "keyMissedPoints": ["Redis 장애 시 멱등성 보장 방법"],
  "completedAt": "2026-07-16T10:05:30Z"
}
```

### GET /api/interview/personas

MVP는 단일 기본 페르소나. 다중 페르소나 선택은 미확정.

```json
{
  "personas": [
    {
      "id": "default",
      "name": "기술 면접관",
      "focusAreas": ["설계 근거", "수치 기반 검증", "트레이드오프"]
    }
  ]
}
```

> 페르소나별 가중치 프리셋(토스 CTO·DBA 등)의 전체 설계는 `AI_INTERVIEW_SYSTEM.md`
> "채점·페르소나 설계" 섹션(미확정)에 보존돼 있다.

---

# Phase 2 — 조회수 API

> **위상 라벨: Phase 2 (조회수 시스템, prd.yaml 현재 미착수).** Workers + KV 필요.

### GET / POST /api/posts/[slug]/views

조회수 조회/증가. 동일 IP 24시간 내 중복 카운트 방지 (Worker KV).

```json
// POST 응답 200
{ "views": 1236 }
```

---

# Phase 3 — 임베딩 파이프라인 API (ADR-026)

> **위상 라벨: Phase 3.** 발행 글 30편 도달 시 가동. 임베딩은 Cloudflare
> Vectorize(pgvector 아님) + Workers AI 내장 모델(768d)로 생성한다.

### POST /api/internal/embeddings/generate

글 발행 시 자동 호출. `X-Internal-Secret` 헤더로 인증. Velite 빌드 산출물을
섹션 단위 청킹 → 임베딩 → Vectorize 저장.

```json
// Request
{ "slug": "spring-idempotency-design", "force": false }

// Response 200
{ "slug": "spring-idempotency-design", "chunksCreated": 12, "durationMs": 2100 }
```

`POST /api/internal/embeddings/reindex` — 임베딩 모델 교체 시 전체 재인덱싱.

---

## Rate Limiting

두 계층으로 분리한다.

**1. 비용 rate limit (ADR-024 — 인증 키별, 권위 기준)**

| 항목 | 관리자 | 체험 키 |
|------|:---:|:---:|
| 턴당 입력 상한 | 4,000 토큰 | 4,000 토큰 |
| 일일 제한 | 20턴 | 15턴 |
| 월간 제한 | 150턴 | 50턴/키 |
| 월 총 예산 | **15,000원 hard cap** (초과 시 전체 중단) ||

면접 메시지 엔드포인트의 실제 상한은 이 **턴 기반 한도**다 (분당 빈도 제한이 아님).

**2. 요청 빈도 제한 (남용 방지 보조 — Cloudflare Workers Rate Limiting)**

| 엔드포인트 | 제한 | 윈도우 |
|-----------|------|--------|
| `POST /api/interview/sessions/[id]/messages` | 턴 한도(ADR-024) + 10회 | 1분 |
| `POST /api/interview/sessions` | 5회 | 1시간 |
| `POST /api/trial/verify` | 10회 | 1분 |
| `POST /api/posts/[slug]/views` | 60회 | 1분 |

---

## 오류 응답 공통 포맷

```json
{ "error": "ERROR_CODE", "message": "사람이 읽을 수 있는 오류 설명", "details": {} }
```

| 코드 | HTTP | 설명 |
|------|------|------|
| `VALIDATION_ERROR` | 400 | 요청 파라미터 유효성 오류 |
| `INVALID_KEY` | 401 | 체험 키/Cookie 토큰 무효·만료 (ADR-023) |
| `NOT_FOUND` | 404 | 리소스 없음 |
| `SESSION_NOT_FOUND` | 404 | 세션 없음 (KV TTL 만료 포함) |
| `SESSION_FINISHED` | 409 | 종료된 세션에 메시지 전송 시도 |
| `RATE_LIMITED` | 429 | 턴/빈도 한도 초과 (ADR-024) |
| `INTERNAL_ERROR` | 500 | 서버 내부 오류 |
| `LLM_UNAVAILABLE` | 503 | Claude API 응답 없음 |

---

## 구현 순서 (위상별)

```
Phase 2 MVP
  1. 인증 게이팅        POST /api/trial/verify (ADR-023, 4계층)
  2. 비용 통제          턴 기반 rate limit (ADR-024, Sonnet 단일)
  3. 면접 세션·메시지    POST /api/interview/sessions[/id]/messages (SSE, 전체 글 주입)
  4. (미확정) 채점       finish / score / 다중 페르소나

Phase 2 (병행 가능)
  · 조회수              POST /api/posts/[slug]/views (Worker KV)
  · 검색(Cmd+K)         빌드타임 인덱스 + 클라 fuse.js (서버 API 아님)

Phase 3 (글 30편+)
  · 임베딩 파이프라인    POST /api/internal/embeddings/* (Vectorize, ADR-026)
  · 2-tier 다이내믹      Opus/Sonnet 턴 분기 (ADR-024)
  · PostgreSQL          세션·채점 영속 (ADR-027)
```

세부 로드맵은 `ROADMAP.md` Phase 2/3 · `.claude/rules/prd.yaml`을 SSOT로 따른다.
