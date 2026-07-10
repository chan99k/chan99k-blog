# API 설계 문서

chan99k's 블로그 전체 API 스펙.
Next.js 16 App Router Route Handlers 기반, Cloudflare Workers Edge Runtime 배포.

---

> **정합성 노티스 (2026-07-10)** — 이 문서는 2026-06-08 원안이며, 이후 확정된
> ADR-023~031 및 Phase 2 MVP 축소(ADR-026 후속 재분류)와 아래 항목이 충돌한다.
> **충돌 시 ADR이 우선한다.** Phase 2 착수 시 이 표를 기준으로 본문을 재작성하고
> 노티스를 제거할 것. 그 전까지 본문은 Phase 3 지향 원안 참고자료로만 사용한다.
>
> | 이 문서 (원안) | 확정 결정 | 근거 |
> |---------------|----------|------|
> | Next.js Route Handler + Edge Runtime, ISR | 블로그는 순수 SSG (`output: 'export'`) — 동적 API는 별도 Cloudflare Workers로 격리 | ADR-031, backend.md 배포 경계 |
> | 인증: Phase 1 없음 → Phase 2 Supabase JWT | 키 기반 게이팅 + 4계층 방어 + httpOnly Cookie 플로우. 키·세션은 Workers KV (DB 미도입) | ADR-023 |
> | 모델 `claude-opus-4-5` | Sonnet 단일로 시작, 2-tier 다이내믹 분기는 Phase 3 | ADR-024 |
> | RAG 검색(`retrieveRelevantChunks`) + 임베딩 내부 API | MVP는 정형 질문 풀 + 전체 블로그 글 컨텍스트 직접 주입. RAG(Cloudflare Vectorize — pgvector 아님)는 Phase 3 | ADR-026 후속 재분류 |
> | PostgreSQL 저장 (`onFinish` DB 저장, 세션 히스토리) | MVP는 무DB — 세션 상태는 Workers KV. DB(GCP e2-micro)는 Phase 3 | ADR-027 |
> | 블로그 콘텐츠 API (`GET /api/posts` 등) | SSG가 정적으로 제공하므로 콘텐츠 API 불필요. 동적 필요분은 조회수뿐 | ADR-031 |
> | Rate Limiting 표 | ADR-024 비용 상한 설계와 대조해 재산정 필요 | ADR-024 |

---

## 기술 결정 요약

| 항목 | 선택 | 이유 |
|------|------|------|
| 스트리밍 | SSE (Server-Sent Events) | Cloudflare Workers WebSocket → Durable Objects 필요 (비용/복잡도 과다) |
| 클라이언트 스트리밍 | Vercel AI SDK `useChat` | SSE 파싱/재연결 자동 처리 |
| 서버 스트리밍 | `streamText` + `toDataStreamResponse()` | provider 추상화, `onFinish` DB 저장 |
| 일반 API | REST JSON | 단순 CRUD에 WebSocket/SSE 불필요 |
| 인증 (Phase 1) | 없음 (단일 유저) | 개인 블로그, public read |
| 인증 (Phase 2) | Supabase Auth JWT | `Authorization: Bearer <token>` |

---

## 엔드포인트 목록

### 블로그 콘텐츠 (공개)

```
GET  /api/posts              -- 포스팅 목록 (페이지네이션, 태그 필터)
GET  /api/posts/[slug]       -- 포스팅 단건 (조회수 증가 포함)
GET  /api/posts/[slug]/views -- 조회수 조회
POST /api/posts/[slug]/views -- 조회수 증가
GET  /api/tags               -- 태그 목록 + 포스팅 수
GET  /api/search             -- 전문 검색 (fuse.js 기반)
```

### AI 모의면접

```
POST /api/interview/sessions              -- 세션 생성
POST /api/interview/sessions/[id]/messages -- 메시지 전송 (SSE)
POST /api/interview/sessions/[id]/finish  -- 세션 종료 + 채점 요청
GET  /api/interview/sessions/[id]/score  -- 채점 결과 폴링
GET  /api/interview/sessions             -- 세션 히스토리
GET  /api/interview/personas             -- 페르소나 목록
```

### 임베딩 파이프라인 (내부)

```
POST /api/internal/embeddings/generate   -- 포스팅 임베딩 생성
POST /api/internal/embeddings/reindex    -- 전체 재인덱싱
```

---

## 블로그 콘텐츠 API

### GET /api/posts

포스팅 목록 반환. Velite로 빌드된 정적 데이터 사용 (ISR).

**Query Parameters**

| 파라미터 | 타입 | 기본값 | 설명 |
|---------|------|--------|------|
| `page` | number | 1 | 페이지 번호 |
| `limit` | number | 10 | 페이지당 항목 수 (max 50) |
| `tag` | string | - | 태그 필터 |
| `category` | string | - | 카테고리 필터 |
| `q` | string | - | 검색어 (전문 검색) |

**Response 200**

```json
{
  "posts": [
    {
      "slug": "spring-idempotency-design",
      "title": "3계층 멱등성 설계",
      "summary": "Redis AOP(L1) → DB 서비스 가드(L2) → @EventIdempotent(L3)",
      "tags": ["spring", "redis", "idempotency"],
      "category": "backend",
      "publishedAt": "2026-01-15",
      "views": 1234,
      "readingTime": 8
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 42,
    "totalPages": 5
  }
}
```

---

### GET /api/posts/[slug]

**Response 200**

```json
{
  "slug": "spring-idempotency-design",
  "title": "3계층 멱등성 설계",
  "content": "...",
  "tags": ["spring", "redis"],
  "category": "backend",
  "publishedAt": "2026-01-15",
  "updatedAt": "2026-02-01",
  "views": 1235,
  "readingTime": 8,
  "toc": [
    { "id": "overview", "title": "개요", "depth": 2 },
    { "id": "l1-redis", "title": "L1: Redis AOP", "depth": 3 }
  ]
}
```

**Response 404**

```json
{ "error": "NOT_FOUND", "message": "포스팅을 찾을 수 없습니다." }
```

---

### POST /api/posts/[slug]/views

조회수 증가. 동일 IP 24시간 내 중복 카운트 방지 (Cloudflare KV 활용).

**Response 200**

```json
{ "views": 1236 }
```

---

### GET /api/search

**Query Parameters**

| 파라미터 | 타입 | 설명 |
|---------|------|------|
| `q` | string (required) | 검색어 (min 2자) |
| `limit` | number | 결과 수 (기본 10, max 20) |

**Response 200**

```json
{
  "results": [
    {
      "slug": "spring-idempotency-design",
      "title": "3계층 멱등성 설계",
      "excerpt": "...Redis AOP를 활용한 <mark>멱등성</mark> 처리...",
      "tags": ["spring", "redis"],
      "score": 0.92
    }
  ],
  "query": "멱등성",
  "total": 3
}
```

---

## AI 모의면접 API

### POST /api/interview/sessions

세션 생성. 페르소나 + 대상 포스팅 선택.

**Request Body**

```json
{
  "personaId": "toss-cto",
  "postSlugs": ["spring-idempotency-design", "spring-batch-etl"],
  "weights": {
    "technical": 0.30,
    "depth": 0.25,
    "communication": 0.15,
    "practical": 0.20,
    "persona": 0.10
  }
}
```

`weights` 생략 시 페르소나 기본 프리셋 적용.

**Response 201**

```json
{
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "personaId": "toss-cto",
  "personaName": "토스 CTO 스타일",
  "postSlugs": ["spring-idempotency-design"],
  "weights": { "technical": 0.30, "depth": 0.25, ... },
  "status": "active",
  "createdAt": "2026-06-08T10:00:00Z"
}
```

---

### POST /api/interview/sessions/[id]/messages

메시지 전송 + SSE 스트리밍 응답.

**Request Body**

```json
{
  "content": "Redis AOP를 사용한 이유는 관심사 분리를 위해서입니다..."
}
```

**Response**: `text/event-stream` (SSE)

```
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no

data: {"type":"text","text":"그렇다면 Redis가 다운됐을 때 "}

data: {"type":"text","text":"멱등성이 깨지는 상황을 "}

data: {"type":"text","text":"실제로 테스트해보셨나요?"}

data: {"type":"finish","finishReason":"stop"}
```

**서버 구현 (Next.js Route Handler)**

```typescript
// app/api/interview/sessions/[id]/messages/route.ts
import { streamText } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';

export const runtime = 'edge';

export async function POST(req: Request, { params }) {
  const { content } = await req.json();
  const session = await getSession(params.id);
  const persona = await loadPersona(session.personaId);
  const chunks = await retrieveRelevantChunks(content, session.postSlugs);

  const result = streamText({
    model: anthropic('claude-opus-4-5'),
    system: buildSystemPrompt(persona, chunks),
    messages: await getSessionMessages(params.id),
    onFinish: async ({ text }) => {
      await saveMessage(params.id, 'assistant', text);
    },
  });

  return result.toDataStreamResponse();
}
```

**Error Responses**

| 상태 코드 | 오류 코드 | 설명 |
|---------|---------|------|
| 404 | `SESSION_NOT_FOUND` | 세션 없음 |
| 409 | `SESSION_FINISHED` | 이미 종료된 세션 |
| 429 | `RATE_LIMITED` | 요청 빈도 초과 |

---

### POST /api/interview/sessions/[id]/finish

세션 종료 + 채점 비동기 시작.

**Response 202** (Accepted — 채점은 비동기)

```json
{
  "sessionId": "550e8400-...",
  "status": "scoring",
  "message": "채점이 시작되었습니다. /api/interview/sessions/{id}/score 에서 결과를 확인하세요.",
  "estimatedSeconds": 30
}
```

---

### GET /api/interview/sessions/[id]/score

채점 결과 폴링. 채점 완료 전에는 `scoring` 상태 반환.

**Response 200 (채점 중)**

```json
{
  "status": "scoring",
  "progress": { "completed": 3, "total": 5 }
}
```

**Response 200 (채점 완료)**

```json
{
  "status": "done",
  "sessionId": "550e8400-...",
  "totalScore": 72.4,
  "scores": [
    {
      "agentName": "기술 정확성",
      "rawScore": 80.0,
      "weight": 0.30,
      "weightedScore": 24.0,
      "feedback": "멱등성 3계층 구조는 정확하게 설명했으나, Redis 장애 시 폴백 전략이 누락됨"
    },
    {
      "agentName": "깊이",
      "rawScore": 75.0,
      "weight": 0.25,
      "weightedScore": 18.75,
      "feedback": "원리 이해는 있으나 at-least-once vs exactly-once 트레이드오프 미언급"
    }
  ],
  "overallFeedback": "기술적 정확성은 양호하나 장애 시나리오와 대안 설계를 보완할 것",
  "keyMissedPoints": [
    "Redis 장애 시 멱등성 보장 방법",
    "Outbox 패턴에서 중복 발행 감지 구체적 구현"
  ],
  "completedAt": "2026-06-08T10:05:30Z"
}
```

---

### GET /api/interview/personas

사용 가능한 면접관 페르소나 목록.

**Response 200**

```json
{
  "personas": [
    {
      "id": "toss-cto",
      "name": "토스 CTO 스타일",
      "description": "결제 도메인 전문가. 설계 근거와 수치 기반 답변을 집요하게 파고듦",
      "focusAreas": ["멱등성", "분산 트랜잭션", "성능"],
      "defaultWeights": {
        "technical": 0.30,
        "depth": 0.30,
        "communication": 0.15,
        "practical": 0.20,
        "persona": 0.05
      }
    },
    {
      "id": "dba-expert",
      "name": "DBA 전문가",
      "description": "인덱스, 쿼리 최적화, 정규화 원칙을 기준으로 평가",
      "focusAreas": ["인덱스", "쿼리 최적화", "정규화"],
      "defaultWeights": {
        "technical": 0.40,
        "depth": 0.30,
        "communication": 0.10,
        "practical": 0.15,
        "persona": 0.05
      }
    }
  ]
}
```

---

## 오류 응답 공통 포맷

```json
{
  "error": "ERROR_CODE",
  "message": "사람이 읽을 수 있는 오류 설명",
  "details": { }
}
```

**공통 오류 코드**

| 코드 | HTTP | 설명 |
|------|------|------|
| `VALIDATION_ERROR` | 400 | 요청 파라미터 유효성 오류 |
| `NOT_FOUND` | 404 | 리소스 없음 |
| `SESSION_NOT_FOUND` | 404 | 세션 없음 |
| `SESSION_FINISHED` | 409 | 종료된 세션에 메시지 전송 시도 |
| `RATE_LIMITED` | 429 | 요청 빈도 초과 |
| `INTERNAL_ERROR` | 500 | 서버 내부 오류 |
| `LLM_UNAVAILABLE` | 503 | LLM API 응답 없음 |

---

## Rate Limiting

Cloudflare Workers Rate Limiting API 활용.

| 엔드포인트 | 제한 | 윈도우 |
|-----------|------|--------|
| `POST /api/interview/sessions/[id]/messages` | 30회 | 1분 |
| `POST /api/interview/sessions` | 5회 | 1시간 |
| `GET /api/search` | 60회 | 1분 |
| 기타 GET | 120회 | 1분 |

---

## 내부 API (임베딩 파이프라인)

### POST /api/internal/embeddings/generate

블로그 포스팅 발행 시 자동 호출. `X-Internal-Secret` 헤더로 인증.

**Request Body**

```json
{
  "slug": "spring-idempotency-design",
  "force": false
}
```

`force: true` 시 기존 임베딩 삭제 후 재생성.

**Response 200**

```json
{
  "slug": "spring-idempotency-design",
  "chunksCreated": 12,
  "tokensUsed": 3840,
  "durationMs": 2100
}
```

---

## 구현 순서 (권장)

```
1단계: 정적 콘텐츠 API
  GET /api/posts, /api/posts/[slug], /api/tags
  (Velite 빌드 데이터 그대로 반환 — DB 불필요)

2단계: 조회수
  POST /api/posts/[slug]/views
  (Cloudflare KV → PostgreSQL 순서로 구현)

3단계: 검색
  GET /api/search
  (fuse.js + 빌드 시 생성된 search index)

4단계: AI 면접 (임베딩 파이프라인 → 채팅 → 채점 순서)
  POST /api/internal/embeddings/generate
  POST /api/interview/sessions
  POST /api/interview/sessions/[id]/messages (SSE)
  POST /api/interview/sessions/[id]/finish
  GET  /api/interview/sessions/[id]/score
```
