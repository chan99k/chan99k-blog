# AI 모의면접 시스템 설계

chan99k's 블로그에 탑재되는 개인화 기술 면접 AI 시스템.
블로그 포스팅을 기반으로 작성자 본인이 쓴 글의 내용에 대해 실시간 꼬리질문형 면접을 제공한다.

---

> **정합성 노티스 (2026-07-10)** — 이 문서는 2026-06-08 원안이며, 이후 확정된
> ADR-023~028 및 Phase 2 MVP 축소(ADR-026 후속 재분류)와 아래 항목이 충돌한다.
> **충돌 시 ADR이 우선한다.** Phase 2 착수 시 이 표를 기준으로 본문을 재작성하고
> 노티스를 제거할 것.
>
> | 이 문서 (원안) | 확정 결정 | 근거 |
> |---------------|----------|------|
> | pgvector(PostgreSQL) 전면 사용 | 벡터 스토어는 Cloudflare Vectorize. DB 자체가 Phase 3 (그 전까지 무DB, 상태는 Workers KV) | ADR-026, ADR-027 |
> | Phase 1(개인) / Phase 2(멀티유저 SaaS) 구분 | 현행: Phase 2 = MVP(정형 질문 풀 + 전체 글 컨텍스트, RAG 없이), Phase 3 = Personalization(RAG·DB·다이내믹 모델) + SaaS 검토 | ROADMAP.md, ADR-026 후속 재분류 |
> | 임베딩 파이프라인 (청킹, text-embedding-3-small, Route Handler 트리거) | Phase 3 — Vectorize 기준으로 재설계. Next.js Route Handler는 SSG 제약상 불가 (별도 Workers) | ADR-026, ADR-031 |
> | `claude-opus-4-5` 면접 / haiku 채점 | Sonnet 단일로 시작, 모델 분리는 Phase 3 | ADR-024 |
> | Supabase Auth + RLS (멀티유저) | 인증은 키 기반 게이팅 + Workers KV. Supabase는 Phase 3 독립 SaaS 검토 시에만 | ADR-023 |
> | 구현 로드맵 (Phase 1a/1b/2) | ROADMAP.md Phase 2/3 섹션으로 대체됨 | ROADMAP.md |
> | 다중 에이전트 채점·페르소나·가중치·모범 답안 하네스 | 설계는 유지하되 MVP 포함 범위 미확정 — Phase 2 착수 시 결정 | — |

---

## 목적 및 범위

- **Phase 1**: chan99k 개인 블로그 전용 (단일 유저, 로그인 없음)
- **Phase 2**: 멀티유저 SaaS — 누구나 자기 블로그 포스팅으로 AI 면접 사용 가능

핵심 가치:
1. 내가 쓴 글 기반으로만 질문 → 면접 공격 방어 실전 훈련
2. 답변 내용에 따라 꼬리질문 동적 생성 → 진짜 면접과 동일한 압박
3. 다중 에이전트 채점 + 모범 답안 하네스 → 신뢰도 있는 피드백
4. 면접관 페르소나 시스템 → 상황별 맞춤 훈련

---

## 전체 시스템 흐름

```
+--------------------+     +------------------+     +------------------+
|   Blog Post 작성   | --> |  Content Pipeline | --> |  pgvector 저장   |
|   (MDX 발행)       |     |  (청킹 + 임베딩)  |     |  (PostgreSQL)    |
+--------------------+     +------------------+     +------------------+

면접 세션 시작
      |
      v
+--------------------+     +------------------+
|  페르소나 선택      | --> | SOUL.md 로드      |
|  (토스CTO, DBA...) |     | (시스템 프롬프트) |
+--------------------+     +------------------+
      |
      v
+--------------------+     +------------------+     +------------------+
|  RAG Retrieval     | --> |  초기 질문 생성   | --> |  SSE 스트리밍    |
|  (cosine top-k)    |     |  (LLM + 컨텍스트) |     |  출력            |
+--------------------+     +------------------+     +------------------+

실시간 면접 루프
      |
      v
+--------------------+     +------------------+     +------------------+
|  사용자 답변 수신  | --> |  답변 분석        | --> |  꼬리질문 생성   |
|                    |     |  (약점/강점 탐지) |     |  or 주제 전환    |
+--------------------+     +------------------+     +------------------+

세션 종료 → 채점
      |
      v
+---------------------------------------------------------------------+
|  채점 서브에이전트 N개 병렬 실행                                     |
|  A1: 기술 정확성    A2: 깊이    A3: 커뮤니케이션                     |
|  A4: 실무 적용      A5: 페르소나 관점                                |
|         |                |                |                          |
|         +----------------+----------------+                          |
|                          v                                           |
|                  가중치 집계 + 종합 피드백 생성                       |
+---------------------------------------------------------------------+
```

---

## 임베딩 파이프라인

### 청킹 전략

```
MDX 파일
  |
  v
섹션 단위 분할 (## 헤딩 기준)
  |
  v
512 토큰 max, 64 토큰 overlap sliding window
  |
  v
메타데이터 첨부:
  {
    post_id:       "slug",
    section_title: "## 멱등성 설계",
    tags:          ["spring", "redis", "idempotency"],
    created_at:    "2026-01-15",
    author_id:     "chan99k"  -- Phase 2: multi-user
  }
  |
  v
임베딩 모델: text-embedding-3-small (OpenAI) or claude-3-haiku
  |
  v
pgvector (1536-dim vector) 저장
```

### 임베딩 파이프라인 트리거

| 트리거 | 처리 방식 | 구현 |
|--------|----------|------|
| 블로그 포스팅 발행 | 즉시 처리 (소량) | Next.js Route Handler |
| 대량 재처리 | 배치 | Spring Boot Batch (선택적) |
| 임베딩 모델 교체 | 전체 재처리 배치 | 수동 트리거 |

---

## 다중 에이전트 채점 시스템

### 채점 에이전트 구성

```
세션 종료 이벤트
      |
      v
Promise.all([
  scoringAgent("기술 정확성"),   -- 사실 오류, 개념 혼동
  scoringAgent("깊이"),          -- 표면적 vs 원리 이해
  scoringAgent("커뮤니케이션"),  -- 논리 구조, 전달력
  scoringAgent("실무 적용"),     -- 프로젝트 경험 연결
  scoringAgent("페르소나 관점"), -- 선택된 면접관 기준
])
      |
      v
가중치 집계 → 종합 점수 + 피드백
```

### 가중치 시스템

**기본 가중치 (균등 배분)**

| 에이전트 | 기본 가중치 |
|---------|------------|
| 기술 정확성 | 0.20 |
| 깊이 | 0.20 |
| 커뮤니케이션 | 0.20 |
| 실무 적용 | 0.20 |
| 페르소나 | 0.20 |

**페르소나 프리셋 (사용자 커스텀 가능)**

| 페르소나 | 기술 정확성 | 깊이 | 커뮤니케이션 | 실무 적용 | 페르소나 |
|---------|-----------|------|------------|---------|---------|
| 토스 CTO | 0.30 | 0.30 | 0.15 | 0.20 | 0.05 |
| DBA | 0.40 | 0.30 | 0.10 | 0.15 | 0.05 |
| 보안 담당자 | 0.35 | 0.25 | 0.10 | 0.25 | 0.05 |
| HR 담당자 | 0.15 | 0.15 | 0.40 | 0.20 | 0.10 |
| Google 리쿠르터 | 0.25 | 0.25 | 0.25 | 0.15 | 0.10 |
| 프론트 개발자 | 0.20 | 0.20 | 0.25 | 0.25 | 0.10 |

사용자가 슬라이더 UI로 직접 가중치 조정 가능 (합계 = 1.0 강제).

### 모범 답안 하네스 (Ground Truth DB)

```
model_answers 테이블
  |-- id
  |-- question_pattern  -- 질문 패턴 (정규화된 형태)
  |-- answer_text       -- 모범 답안 본문
  |-- key_points        -- JSON: 채점 기준 핵심 포인트 목록
  |-- difficulty        -- ENUM: junior / mid / senior
  |-- tags              -- 기술 태그
  |-- source_post_id    -- 연결된 블로그 포스팅 (nullable)
  |-- created_at

채점 시 활용:
  1. 질문 패턴으로 모범 답안 검색 (벡터 유사도)
  2. 채점 프롬프트에 key_points 첨부
  3. 에이전트는 key_points 기준으로 커버리지 측정
```

---

## 면접관 페르소나 시스템 (SOUL.md)

각 페르소나는 독립 마크다운 파일로 관리. LLM 시스템 프롬프트에 그대로 주입.

### 파일 구조

```
/personas
  ├── toss-cto.md
  ├── dba-expert.md
  ├── security-engineer.md
  ├── hr-manager.md
  ├── google-recruiter.md
  └── frontend-developer.md
```

### SOUL.md 파일 형식 예시

```markdown
# 페르소나: 토스 CTO 스타일

## 정체성
토스(Viva Republica) 기술 책임자. 
결제 도메인 10년 경력. 대용량 트랜잭션 시스템 설계 전문가.

## 질문 스타일
- 설계 선택의 근거를 끝까지 파고든다
- "왜 그렇게 설계했나요?"를 반드시 따라붙인다
- 수치 기반 답변을 요구한다 ("측정했나요?")
- 대안과 트레이드오프를 비교하도록 압박한다

## 관심 영역 (가중치 반영)
1. 멱등성, 중복 처리, 재시도 안전성
2. 분산 트랜잭션, eventual consistency
3. 대용량 처리 성능 (TPS, latency SLA)
4. 장애 대응 및 복구 설계

## 금기 표현 (이 표현이 나오면 압박 강화)
- "아마도", "~인 것 같아요" → "정확히 알고 답변해주세요"
- 단순 나열 → "구체적인 사례를 들어주세요"
```

---

## 실시간 면접 인터페이스

### SSE 스트리밍 흐름

```
Client (Browser)                Server (Next.js Route Handler)
     |                                       |
     |-- POST /api/interview/message ------->|
     |                                       |-- Vercel AI SDK streamText()
     |                                       |   model: anthropic('claude-opus-4-5')
     |                                       |   system: SOUL.md + RAG 청크
     |                                       |   messages: 전체 대화 히스토리
     |                                       |
     |<-- SSE stream (text/event-stream) ----|
     |   data: {"type":"text","text":"..."}  |
     |   data: {"type":"text","text":"..."}  |
     |   ...                                 |
     |   data: [DONE]                        |
     |                                       |-- onFinish: DB 저장
```

### 꼬리질문 생성 로직

```
사용자 답변 분석 프롬프트:
  - 답변에서 약점/불확실성 감지 → 해당 포인트 집중 꼬리질문
  - 답변이 충분히 깊으면 → 다음 주제로 이동
  - 모범 답안 key_points 중 미언급 항목 → 해당 항목 유도 질문
  - 페르소나 관심 영역과 답변 내용 교차 → 페르소나 특화 꼬리질문
```

### UI 구성 (채팅 스타일)

```
+--------------------------------------------------+
|  면접관: DBA Expert                  [설정]      |
+--------------------------------------------------+
|                                                  |
|  [DBA] pgvector에서 IVFFlat vs HNSW 인덱스       |
|  선택 기준을 설명해주세요.                         |
|                                                  |
|  [나] HNSW는 검색 속도가 빠르지만 메모리를...      |
|                                                  |
|  [DBA] 메모리 사용량을 실제로 측정해보셨나요?      |
|  구체적인 수치를 말씀해주세요.                     |
|                                                  |
+--------------------------------------------------+
|  [답변 입력창...                       ] [전송]   |
+--------------------------------------------------+
|  [세션 종료 및 채점]                              |
+--------------------------------------------------+
```

---

## 데이터 모델

### PostgreSQL 스키마

```sql
-- 블로그 포스팅 청크 + 임베딩
CREATE TABLE post_chunks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id     TEXT NOT NULL,           -- MDX slug
    author_id   TEXT NOT NULL DEFAULT 'chan99k',
    section     TEXT,                    -- 섹션 제목
    content     TEXT NOT NULL,
    tags        TEXT[],
    embedding   vector(1536),            -- pgvector
    created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON post_chunks USING ivfflat (embedding vector_cosine_ops);

-- 면접 세션
CREATE TABLE interview_sessions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id   TEXT NOT NULL DEFAULT 'chan99k',
    persona_id  TEXT NOT NULL,           -- 페르소나 파일명
    post_ids    TEXT[],                  -- 대상 포스팅 목록
    weights     JSONB,                   -- 가중치 설정
    status      TEXT DEFAULT 'active',   -- active / scoring / done
    started_at  TIMESTAMPTZ DEFAULT now(),
    ended_at    TIMESTAMPTZ
);

-- 대화 메시지
CREATE TABLE interview_messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES interview_sessions(id),
    role        TEXT NOT NULL,           -- user / assistant
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT now()
);

-- 채점 결과
CREATE TABLE scoring_results (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES interview_sessions(id),
    agent_name  TEXT NOT NULL,           -- 채점 에이전트 이름
    raw_score   NUMERIC(4,2),            -- 0.00 ~ 100.00
    weight      NUMERIC(4,3),            -- 가중치
    feedback    TEXT,
    created_at  TIMESTAMPTZ DEFAULT now()
);

-- 모범 답안
CREATE TABLE model_answers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_pattern TEXT NOT NULL,
    answer_text     TEXT NOT NULL,
    key_points      JSONB,               -- 채점 기준 포인트 배열
    difficulty      TEXT,               -- junior / mid / senior
    tags            TEXT[],
    source_post_id  TEXT,
    embedding       vector(1536),        -- 질문 패턴 임베딩
    created_at      TIMESTAMPTZ DEFAULT now()
);
```

---

## API 엔드포인트 (요약)

| 메서드 | 경로 | 설명 |
|--------|------|------|
| POST | `/api/interview/sessions` | 세션 시작 (페르소나 + 포스팅 선택) |
| POST | `/api/interview/sessions/[id]/messages` | 메시지 전송 (SSE 응답) |
| POST | `/api/interview/sessions/[id]/finish` | 세션 종료 + 채점 요청 (202 Accepted) |
| GET | `/api/interview/sessions/[id]/score` | 채점 결과 폴링 |
| GET | `/api/interview/personas` | 페르소나 목록 |
| GET | `/api/interview/sessions` | 세션 히스토리 |

상세 API 스펙은 API_DESIGN.md 참조.

---

## 기술 스택

| 컴포넌트 | 기술 선택 | 이유 |
|---------|---------|------|
| 스트리밍 | Vercel AI SDK (`streamText` + `useChat`) | SSE 자동 처리, provider 교체 용이 |
| LLM | Anthropic Claude (claude-opus-4-5 for interview, haiku for scoring) | 품질 vs 비용 분리 |
| 임베딩 | text-embedding-3-small | 비용 저렴, 성능 충분 |
| 벡터 DB | pgvector (PostgreSQL 확장) | 별도 인프라 불필요 |
| 실시간 | SSE (not WebSocket) | Cloudflare Workers WebSocket 제약 |
| 배치 (선택) | Spring Boot Batch | 임베딩 대량 재처리용 |
| 캐싱 | Cloudflare KV | 페르소나 문서, 채점 중간 결과 |

---

## Phase 2: 멀티유저 확장 고려사항

Phase 1 스키마에서 `author_id` 컬럼을 이미 포함하여 최소 변경으로 확장 가능.

추가 필요 항목:
- Supabase Auth (Google/GitHub OAuth)
- RLS (Row Level Security): `author_id = auth.uid()` 정책
- 스토리지 격리: R2 버킷 또는 prefix 분리
- 임베딩 생성 rate limit (무료 플랜 vs 유료)
- SOUL.md 커스텀 페르소나 업로드 (유료 기능 후보)

---

## 구현 로드맵

```
Phase 1a (MVP)
  [x] 시스템 설계 완료
  [ ] pgvector 스키마 마이그레이션
  [ ] 임베딩 파이프라인 (발행 시 자동)
  [ ] 기본 채팅 UI + SSE 스트리밍
  [ ] 페르소나 3종 (토스CTO / DBA / HR)

Phase 1b (채점)
  [ ] 다중 에이전트 채점 시스템
  [ ] 모범 답안 하네스 초기 데이터
  [ ] 가중치 커스텀 UI

Phase 2 (SaaS)
  [ ] Supabase Auth
  [ ] 멀티유저 RLS
  [ ] 커스텀 페르소나 업로드
  [ ] 결제 연동
```
