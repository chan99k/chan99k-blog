# AI 모의면접 시스템 설계

chan99k's 블로그에 탑재되는 개인화 기술 면접 AI 시스템.
블로그 포스팅을 기반으로 작성자 본인이 쓴 글의 내용에 대해 실시간 꼬리질문형 면접을 제공한다.

> **정합화 이력 (2026-07-16)** — 이 문서는 2026-06-08 원안을 확정 ADR-023~028 및
> Phase 2/3 재분류(ADR-026 후속, 2026-07-10) 기준으로 재작성한 판본이다.
> 폐기된 원안 전제(pgvector 전면 사용 / Supabase Auth / opus·haiku 모델 분리 /
> Next.js Route Handler / Phase 1·2 SaaS 구분)는 아래 본문에서 확정 결정으로 대체했다.
> 각 섹션은 **위상 라벨**(확정 MVP / 미확정 / Phase 3)로 확신 레벨을 명시한다.
> 상세 API 계약은 `API_DESIGN.md`, 결정 근거 원문은 `ADR.md`를 SSOT로 참조한다.

---

## 위상 정의 — 무엇이 확정이고 무엇이 미확정인가

이 시스템은 두 단계로 나뉘어 구현된다. 경계는 **발행 글 수**다.

| 위상 | 진입 조건 | 범위 | 근거 |
|------|----------|------|------|
| **Phase 2 (MVP)** | Phase 1.5 완료 (포스트 5+, 프로젝트 1+) | 정형 질문 풀 + **전체 블로그 글 컨텍스트 직접 주입 (RAG 없이)**, Sonnet 단일, 키 기반 인증, 무DB(Workers KV) | ADR-023·024·026 후속 재분류 |
| **Phase 3 (Personalization)** | Phase 2 MVP 운영 중 + 발행 글 30편 | Vectorize RAG, 2-tier 다이내믹 모델, PostgreSQL, 멀티유저 SaaS 검토 | ADR-024·026·027 |

**미확정 영역**: 다중 에이전트 채점 · 면접관 페르소나 · 가중치 · 모범 답안 하네스는
설계는 확립됐으나 **MVP 포함 범위가 미정**이다. Phase 2 착수 시 결정한다.
아래 "채점·페르소나 설계" 섹션에 위상 라벨과 함께 보존한다.

**배포 경계**: 블로그(`blog.chan99k.dev`)는 SSG를 유지하고, 동적 면접 기능은
Cloudflare Worker 레이어에서 처리한다. Phase 3 독립 SaaS는 `interview.chan99k.dev`
서브도메인으로 분리한다. `next.config.ts`의 `output: 'export'`를 바꾸는 결정은
ADR 선행이 필수다 (ADR-031).

---

# Phase 2 — MVP 아키텍처 (확정)

## 전체 시스템 흐름 (MVP)

RAG·DB·다이내믹 모델 없이, **전체 블로그 글을 컨텍스트에 직접 주입**하고
**Sonnet 단일**로 4-phase 면접을 구동한다. 상태는 Workers KV에만 둔다.

```
+--------------------+     +----------------------+
|   Blog Post (SSG)  | --> |  Velite 빌드 산출물   |
|   (MDX 발행)       |     |  (.velite → 글 텍스트) |
+--------------------+     +----------------------+
                                     |
                                     v (전체 글 컨텍스트, 30편 미만)
+--------------------+     +----------------------+     +----------------+
|  질문 풀 선택       | --> |  Cloudflare Worker    | --> |  Claude API    |
|  (정형 질문 랜덤)   |     |  키 검증 + rate limit  |     |  (Sonnet)      |
+--------------------+     +----------------------+     +----------------+
                                     |
                                     v
+---------------------------------------------------------------------+
|  4-phase 면접 루프 (SSE 스트리밍)                                    |
|  P1 오프닝 → P2 탐색 → P3 공격 → P4 마무리                           |
|  (MVP: 전 phase Sonnet 단일 / 상태는 Workers KV 세션에 저장)         |
+---------------------------------------------------------------------+
```

MVP가 의도적으로 **빼는 것**과 그 이유:

| 제외 항목 | 이유 | 도입 시점 |
|-----------|------|----------|
| Vectorize RAG | 글 30편 미만은 전체 주입이 토큰 한계 내 (ADR-026 트리거) | Phase 3 |
| PostgreSQL | 세션·키는 Workers KV로 충분, DB 미도입 원칙 (ADR-023) | Phase 3 (ADR-027) |
| Opus / 2-tier | 비용 통제 우선, Sonnet 단일로 "동작하는 면접" 시연 (ADR-024) | Phase 3 |
| Supabase Auth | 키 기반 게이팅이 SSG 유지 + 비용 통제 모두 충족 (ADR-023) | Phase 3 SaaS |

---

## 인증 게이팅 (ADR-023)

블로그 자체 인증은 미도입한다. AI 면접 체험은 **수동 발급 키 + Cloudflare Worker
프록시**로 접근 제어한다. DB·Supabase 없이 Worker KV만으로 키 목록을 관리하여
SSG 구조를 유지한다.

### 키 전달 경로 (2가지)

1. **URL 전달** (면접관/지인): `blog.chan99k.dev?trial=abc-123` → Worker 검증 →
   Cookie 설정 + localStorage 백업 → 파라미터 제거 후 리다이렉트
2. **모달 입력** (URL 없이 방문): 답변 입력 시 키 입력 모달 → Worker 검증 → 동일

### Cookie 설정 플로우

Cookie 설정 주체는 정적 페이지가 아니라 **Cloudflare Worker**다. SSG는 렌더링
레이어이고, 인증은 Worker 레이어에서 처리된다.

```
클라이언트                          Cloudflare Worker
─────────                          ─────────────────
POST /api/trial/verify
  body: { key: "abc-123" }  ────→  1. KV에서 키 존재/유효성 검증
                                   2. 유효 시 Set-Cookie:
                                      trial_token=<서명 토큰>;
                                      HttpOnly; Secure; SameSite=Strict;
                                      Max-Age=<TTL>
응답 수신                    ←────  3. 200 + Set-Cookie
  └─ 성공 시 키를 localStorage에
     백업 저장 (편의 백업 레이어)

이후 요청 (면접 API)
  fetch(..., credentials: 'include')
  → 브라우저가 Cookie 자동 첨부  ─→  Worker가 토큰 검증 → Claude API 프록시
```

- Worker와 블로그가 같은 사이트여야 `SameSite=Strict` Cookie가 첨부된다 —
  Worker를 `blog.chan99k.dev` 커스텀 도메인 라우트로 바인딩.
- Cookie 만료 시: 클라이언트가 401 수신 → localStorage 백업 키로
  `/api/trial/verify` 자동 재호출 → Cookie 재설정.

### 4계층 방어

| 계층 | 역할 | 방어 대상 |
|------|------|----------|
| httpOnly Cookie | 실제 인증 수단, JS 접근 불가 | XSS 키 탈취 |
| localStorage | Cookie 만료 시 자동 재인증 백업 | UX 마찰 |
| Worker rate limit | 키당 일일 N회 호출 상한 | 비용 폭주 |
| Worker KV 키 삭제 | 즉시 차단 | 비상 상황 |

각 계층은 독립적으로 검증된다 (테스트 규칙 `backend-testing.md`: 키 없음/만료/위조
각각의 거부 경로를 4계층별로 독립 검증).

---

## 비용 상한 (ADR-024)

MVP는 **Sonnet 단일**로 시작한다. 2-tier 다이내믹 모델(Opus/Sonnet 턴 분기)은
Phase 3로 이연한다. Claude API 호출부는 rate limit을 우회할 수 없는 구조로 작성한다.

### rate limit 수치

| | 관리자 | 체험 키 |
|---|:---:|:---:|
| 턴당 입력 상한 | 4,000 토큰 | 4,000 토큰 |
| 일일 제한 | 20턴 (~3세션) | 15턴 (~2세션) |
| 월간 제한 | 150턴 | 50턴/키 |
| 월 총 예산 | **15,000원 hard cap** (초과 시 전체 중단) ||

### 제한 계층

| 계층 | 적용 대상 | 역할 |
|------|----------|------|
| 턴당 입력 상한 | 전체 | 단일 요청 토큰 폭탄 방지 (프롬프트 인젝션) |
| 일일 제한 | 키별 | 하루 비용 통제 |
| 월간 제한 | 키별 | 월 누적 통제 |
| 월 총 예산 | 전체 (모든 키) | 15,000원 hard cap |

> **MVP 단가 (추정)**: Sonnet 1턴 ~25원, Sonnet 6턴 세션 ~150원.
> Opus 혼합 다이내믹 세션(~465원)은 Phase 3 수치.

---

## 상태 저장 — 무DB (Workers KV)

MVP는 PostgreSQL 없이 **Workers KV**만으로 세션 상태와 키를 관리한다.
DB 셋업은 Phase 3 면접 구현 시점으로 이연한다 (ADR-027).

### KV 키 구조

```json
// 접근 키 (관리자 / 체험)
{
  "key": "admin-xxx",
  "tier": "sonnet",           // MVP: 전 키 sonnet. Phase 3에서 "dynamic" 추가
  "model": { "heavy": "sonnet", "light": "sonnet" },
  "dailyLimit": 20,
  "monthlyLimit": 150
}

// 면접 세션 (TTL로 자동 만료 — 영구 저장 불필요)
{
  "sessionId": "sess-xxx",
  "key": "admin-xxx",
  "phase": 3,                 // 현재 4-phase 위치 (1~4)
  "turnCount": 5,
  "messages": [ ... ],        // 대화 히스토리 (컨텍스트 재구성용)
  "startedAt": "..."
}
```

세션은 TTL 기반으로 자동 만료시켜 영구 저장을 피한다. 채점 이력·모범 답안 등
영속이 필요한 데이터가 MVP에 포함될지는 미확정 (아래 채점 섹션 참조).

---

## 4-phase 면접 플로우 (ADR-026)

면접은 4개 phase 사이클로 진행한다. **MVP는 전 phase를 Sonnet 단일로 구동**하며,
RAG 없이 전체 글 컨텍스트를 주입한다. (P3 공격 phase의 Opus 승격과 RAG 검색은
Phase 3 업그레이드다 — 아래 각주 참조.)

```
Phase 1: 오프닝 (1턴)
────────────────────────────────────
  시스템: 질문 풀에서 랜덤 선택
    예) "Spring에서 @Transactional 전파 속성 중
         REQUIRED와 REQUIRES_NEW의 차이를 설명해주세요"
  사용자: 답변

Phase 2: 탐색 (2~3턴)
────────────────────────────────────
  면접관: 답변 기반 구체화 질문
    "실제로 REQUIRES_NEW를 사용해본 경험이 있나요?"
  사용자: "결제 처리할 때..."
  면접관: "결제 실패 시 롤백 범위는 어떻게 설정하셨나요?"
  → 약점/빈틈 탐지

Phase 3: 공격 (2~3턴)
────────────────────────────────────
  면접관: 글에서 쓴 내용과 답변의 간극을 파고듦
    "글에서는 cascade 문제를 분석하셨는데,
     지금 말씀하신 트랜잭션 경계와 어떤 관계가 있나요?"
  → 사용자가 쓴 글 인용하며 모순/빈틈 추격
  → 스토리텔링 유지: "이 사람이 정말 이해하고 쓴 건가?"

Phase 4: 마무리 (1턴)
────────────────────────────────────
  면접관: 핵심 요약 질문 + 종합 피드백 생성
```

> **Phase 3 업그레이드 지점**: 위 플로우에서 (1) P3 공격 phase를 Opus로 승격하는
> 2-tier 다이내믹 분기(ADR-024)와 (2) 답변 임베딩 → Vectorize 검색으로 관련 글
> 청크만 주입하는 RAG(ADR-026)는 발행 글 30편 도달 시 도입한다. MVP는 Sonnet 단일 +
> 전체 글 주입으로 동일 플로우를 구동한다.

### 세션 길이

| 모드 | 시간 | 턴 수 | Phase 구성 |
|------|------|-------|-----------|
| 30분 표준 | ~30분 | 6~8턴 | 1사이클 (P1→P2→P3→P4) |
| 60분 심층 | ~60분 | 12~15턴 | 2사이클 (P1→P2→P3→P2→P3→P4) |

### 질문 풀 설계

| 항목 | 결정 |
|------|------|
| 초기 출처 | 직접 큐레이션 (하드코딩) |
| 카테고리 | Spring, JPA/DB, 인프라, 설계패턴, 자료구조/알고리즘 |
| 출제 로직 | 카테고리 내 랜덤 선택 |
| 확장 (Phase 3) | 사용자 블로그 태그 기반 자동 생성 |
| 확장 (SaaS) | 비개발 직군 커버 + 질문 풀 자동화 |

### SOUL.md 제어 원칙

```
1. 처음 1턴은 질문 풀에서 정형화된 질문을 출제한다.
2. 사용자 답변에서 키워드/의미를 추출한다.
   (Phase 3: 이 지점에서 RAG 검색을 트리거)
3. Phase 2에서 2~3턴 탐색하며 구체적 경험을 끌어낸다.
4. Phase 3에서 사용자가 쓴 글을 인용하며 답변과의 간극을 파고든다.
5. 사용자가 모르는 내용을 가르치지 않는다. 오직 검증만 한다.
6. 전체 플로우의 스토리텔링 중심을 유지한다:
   "이 사람이 정말 이해하고 경험한 것인가?"
```

---

## 실시간 인터페이스 — SSE via Worker

WebSocket이 아닌 **SSE(Server-Sent Events)**로 스트리밍한다 (Cloudflare Workers의
WebSocket 제약 회피). 스트리밍 주체는 Next.js Route Handler가 아니라 **Cloudflare
Worker**다 — SSG(`output: 'export'`)에는 서버 런타임이 없다 (ADR-031).

```
Client (Browser)                Cloudflare Worker
     |                                       |
     |-- POST /api/interview/message ------->|
     |   credentials: 'include'              |-- 1. Cookie 토큰 검증 (ADR-023)
     |                                       |-- 2. rate limit 체크 (ADR-024)
     |                                       |-- 3. Claude API (Sonnet) 스트리밍
     |                                       |   system: SOUL.md + 전체 글 컨텍스트
     |                                       |   messages: KV 세션의 대화 히스토리
     |<-- SSE stream (text/event-stream) ----|
     |   data: {"type":"text","text":"..."}  |
     |   data: [DONE]                        |-- 4. onFinish: KV 세션 갱신
```

### UI 구성 (채팅 스타일)

```
+--------------------------------------------------+
|  면접관 (Phase 2 MVP: 단일 페르소나)   [설정]    |
+--------------------------------------------------+
|                                                  |
|  [면접관] @Transactional의 전파 속성 중          |
|  REQUIRED와 REQUIRES_NEW의 차이는?                |
|                                                  |
|  [나] REQUIRES_NEW는 항상 새 트랜잭션을...         |
|                                                  |
|  [면접관] 실제로 사용해본 경험을 말씀해주세요.     |
|                                                  |
+--------------------------------------------------+
|  [답변 입력창...                       ] [전송]   |
+--------------------------------------------------+
|  [세션 종료]                                     |
+--------------------------------------------------+
```

---

# 채점·페르소나 설계 (MVP 포함 범위 미확정)

> **위상 라벨: 미확정.** 아래 설계는 원안에서 확립됐으나 MVP 포함 여부는 Phase 2
> 착수 시 결정한다 (ADR-026 후속 재분류 노트). 설계를 보존하되 MVP 확정 사항으로
> 오인하지 않도록 이 섹션 전체를 미확정으로 격리한다. 다중 에이전트 채점의 실제
> 구현 시점은 Phase 3(2-tier 모델·DB 도입)과 함께일 가능성이 높다.

## 면접관 페르소나 시스템 (SOUL.md)

각 페르소나는 독립 마크다운 파일로 관리하고 LLM 시스템 프롬프트에 주입한다.
**MVP는 단일 기본 페르소나로 시작**하고, 다중 페르소나 선택 UI는 미확정.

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
결제 도메인 경력의 기술 책임자. 대용량 트랜잭션 시스템 설계 전문가.

## 질문 스타일
- 설계 선택의 근거를 끝까지 파고든다
- "왜 그렇게 설계했나요?"를 반드시 따라붙인다
- 수치 기반 답변을 요구한다 ("측정했나요?")
- 대안과 트레이드오프를 비교하도록 압박한다

## 관심 영역 (가중치 반영)
1. 멱등성, 중복 처리, 재시도 안전성
2. 분산 트랜잭션, eventual consistency
3. 대용량 처리 성능 (TPS, latency SLA)

## 금기 표현 (이 표현이 나오면 압박 강화)
- "아마도", "~인 것 같아요" → "정확히 알고 답변해주세요"
- 단순 나열 → "구체적인 사례를 들어주세요"
```

## 다중 에이전트 채점 시스템

세션 종료 후 관점별 채점 에이전트를 병렬 실행하고 가중치로 집계한다.

```
세션 종료 이벤트
      |
      v
병렬 실행:
  scoringAgent("기술 정확성")   -- 사실 오류, 개념 혼동
  scoringAgent("깊이")          -- 표면적 vs 원리 이해
  scoringAgent("커뮤니케이션")  -- 논리 구조, 전달력
  scoringAgent("실무 적용")     -- 프로젝트 경험 연결
  scoringAgent("페르소나 관점") -- 선택된 면접관 기준
      |
      v
가중치 집계 → 종합 점수 + 피드백
```

### 가중치 시스템

기본은 균등 배분(각 0.20), 페르소나별 프리셋으로 조정, 사용자 슬라이더로
커스텀 가능(합계 = 1.0 강제).

| 페르소나 | 기술 정확성 | 깊이 | 커뮤니케이션 | 실무 적용 | 페르소나 |
|---------|-----------|------|------------|---------|---------|
| 토스 CTO | 0.30 | 0.30 | 0.15 | 0.20 | 0.05 |
| DBA | 0.40 | 0.30 | 0.10 | 0.15 | 0.05 |
| 보안 담당자 | 0.35 | 0.25 | 0.10 | 0.25 | 0.05 |
| HR 담당자 | 0.15 | 0.15 | 0.40 | 0.20 | 0.10 |
| Google 리쿠르터 | 0.25 | 0.25 | 0.25 | 0.15 | 0.10 |
| 프론트 개발자 | 0.20 | 0.20 | 0.25 | 0.25 | 0.10 |

### 모범 답안 하네스 (Ground Truth)

질문 패턴별 모범 답안 + 채점 기준 key_points를 관리하여 채점 커버리지를 측정한다.

```
채점 시 활용:
  1. 질문 패턴으로 모범 답안 검색
  2. 채점 프롬프트에 key_points 첨부
  3. 에이전트는 key_points 기준으로 커버리지 측정
```

> 모범 답안의 영속 저장 방식(질문 패턴 임베딩 검색 여부)은 Phase 3 벡터 인프라와
> 결합되므로, 이 하네스의 구현은 Phase 3 RAG 도입 시점과 함께 확정한다.

---

# Phase 3 — Personalization 아키텍처

> **위상 라벨: Phase 3.** 발행 글 30편 도달이 진입 트리거다. Phase 1.5 목표가 5편,
> Phase 2 MVP 기간 내 30편 도달 가능성이 없으므로 명확히 이연된 단계다.

## Vectorize RAG 파이프라인 (ADR-026)

글이 30편을 넘어 전체 컨텍스트 주입이 토큰 한계에 걸릴 때, 관련 청크만 검색하여
주입하는 RAG로 전환한다. 벡터 저장소는 **Cloudflare Vectorize**다 (pgvector 아님) —
이미 사용 중인 CF 인프라 안에서 완결되고 무료 tier(5M 벡터/30M 쿼리·월)가 충분하다.

```
글 발행 시 (임베딩 생성)
═══════════════════════════════════════════════════
MDX 파일
  ├── Velite 빌드: MDX → 섹션별 분할 (## 단위)
  ├── 512 토큰 sliding window 청킹
  ├── 임베딩 모델 호출 (Workers AI 내장 모델, 768차원)
  └── Cloudflare Vectorize 저장
      metadata: { slug, section, tags, publishedAt }

면접 시 (검색 + 컨텍스트 주입)
═══════════════════════════════════════════════════
사용자 답변
  ├── 답변 텍스트 임베딩
  ├── Vectorize 코사인 유사도 검색 (top-5)
  ├── 검색된 청크 + 면접 이력을 LLM 컨텍스트에 주입
  └── LLM이 사용자 글을 인용하며 맞춤 질문 생성
```

- 임베딩은 OpenAI text-embedding-3-small(1536d)이 **아니라** Workers AI 내장
  모델(768d)이다 — CF 생태계 완결 원칙(ADR-026). 모델 선정(bge-base 계열 vs
  multilingual)은 파생 결정으로 남아 있다.
- 임베딩 트리거는 SSG 제약상 Next.js Route Handler로 불가하며(ADR-031), 별도
  Worker에서 처리한다.
- RAG 방식 비교(빌드타임 키워드 매칭 vs 벡터 검색)와 벡터 DB 선택지(Vectorize /
  Supabase pgvector / Neon) 전체 근거는 ADR-026 원문 참조.

## 2-tier 다이내믹 모델 (ADR-024)

턴 성격에 따라 Opus/Sonnet을 분기하여 비용 40% 절감 + 체감 품질 90% 유지.

```
관리자 키:
  턴 유형 "analyze" | "deep-followup" (P3 공격) → Opus
  턴 유형 "init" | "pivot" | "feedback"        → Sonnet
체험 키:
  전 턴 → Sonnet (하네스로 품질 보완)
```

Worker가 클라이언트의 턴 유형 태그를 기준으로 모델을 분기한다.

## 데이터 모델 — PostgreSQL (ADR-027)

Phase 3에서 GCP e2-micro PostgreSQL을 셋업한다. Phase 2까지는 무DB(Workers KV)
원칙을 유지하므로, 아래 스키마는 **Phase 3 도입 시점**에 적용한다.

```sql
-- 면접 세션 (영속 이력)
CREATE TABLE interview_sessions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author_id   TEXT NOT NULL DEFAULT 'chan99k',  -- SaaS: 멀티유저 키
    persona_id  TEXT NOT NULL,
    post_ids    TEXT[],
    weights     JSONB,
    status      TEXT DEFAULT 'active',            -- active / scoring / done
    started_at  TIMESTAMPTZ DEFAULT now(),
    ended_at    TIMESTAMPTZ
);

CREATE TABLE interview_messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES interview_sessions(id),
    role        TEXT NOT NULL,                    -- user / assistant
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE scoring_results (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES interview_sessions(id),
    agent_name  TEXT NOT NULL,
    raw_score   NUMERIC(4,2),
    weight      NUMERIC(4,3),
    feedback    TEXT,
    created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE model_answers (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_pattern TEXT NOT NULL,
    answer_text      TEXT NOT NULL,
    key_points       JSONB,
    difficulty       TEXT,                        -- junior / mid / senior
    tags             TEXT[],
    source_post_id   TEXT,
    created_at       TIMESTAMPTZ DEFAULT now()
);
```

> 벡터(임베딩)는 이 PostgreSQL이 아니라 Cloudflare Vectorize에 저장한다 — 원안의
> `post_chunks ... vector(1536)` pgvector 스키마는 폐기됐다 (ADR-026).

## 멀티유저 SaaS (검토)

독립 SaaS(`interview.chan99k.dev`)로 확장 시 검토 항목. 확정 아님.

- 인증: Supabase Auth(OAuth) + RLS(`author_id = auth.uid()`) — 이 단계에서만 검토
- 벡터 스토어: Vectorize → Supabase pgvector 마이그레이션 (user_id별 자연 분리)
- 스토리지 격리: R2 버킷 또는 prefix 분리
- 커스텀 페르소나 업로드 / 결제 연동 (유료 기능 후보)
- 오픈소스 로컬 모델(Qwen 70B+) 비용 최적화 재검토 (ADR-024)

---

## 기술 스택 (위상별)

| 컴포넌트 | Phase 2 MVP | Phase 3 | 근거 |
|---------|------------|---------|------|
| 런타임 | Cloudflare Worker | 동일 (+ interview 서브도메인) | ADR-031 |
| LLM | Claude Sonnet 단일 | 2-tier 다이내믹 (Opus/Sonnet) | ADR-024 |
| 인증 | 키 기반 + Worker KV | (SaaS) Supabase Auth 검토 | ADR-023 |
| 상태 저장 | Worker KV (무DB) | GCP PostgreSQL | ADR-027 |
| 컨텍스트 | 전체 글 직접 주입 | Vectorize RAG (top-5) | ADR-026 |
| 임베딩 | (없음) | Workers AI 내장 모델 768d | ADR-026 |
| 실시간 | SSE (Worker) | 동일 | — |
| 채점 | 미확정 | 다중 에이전트 + 모범 답안 하네스 | 미확정 |

원안의 Vercel AI SDK / text-embedding-3-small / pgvector / "별도 인프라 불필요"
전제는 위 표로 대체됐다.

---

## 구현 로드맵

세부 로드맵은 `ROADMAP.md`의 Phase 2/3 섹션과 `.claude/rules/prd.yaml`을 SSOT로
따른다 (원안의 Phase 1a/1b/2 구분은 폐기).

- **Phase 2 (MVP)**: 질문 풀 큐레이션 → 키 인증 게이팅(ADR-023) → 비용
  통제(ADR-024, Sonnet 단일) → 전체 글 컨텍스트 주입 → 4-phase SSE 면접.
  다중 페르소나·채점 하네스 포함 범위는 착수 시 결정.
- **Phase 3 (Personalization)**: 발행 글 30편 도달 시 — Vectorize RAG 파이프라인,
  2-tier 다이내믹 모델, PostgreSQL 셋업, (검토) 독립 SaaS.
