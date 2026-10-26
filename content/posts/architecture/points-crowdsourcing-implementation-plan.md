---
title: "TASK-40/39 포인트 시스템 + 크라우드소싱 MVP 구현 계획"
summary: "면접 시스템은 일일 3회 서버 키 쿼터로 제한 (check_and_increment_quota RPC) ALLOWED_EMAILS 화이트리스트로 접근 제한 (비공개 상태) 문제은행은 관리자만 CRUD 가능 (interview_questions 테이블)"
publishedAt: 2026-03-13
category: architecture
tags: ["blog", "architecture"]
status: draft
source: "vault:01-Projects/blog/260313-BLOG-01-points-crowdsourcing-implementation-plan.md"
---
## 1. 배경

### 현재 상태
- 면접 시스템은 일일 3회 서버 키 쿼터로 제한 (check_and_increment_quota RPC)
- ALLOWED_EMAILS 화이트리스트로 접근 제한 (비공개 상태)
- 문제은행은 관리자만 CRUD 가능 (interview_questions 테이블)

### 목표
- 포인트 기반 과금 모델로 전환 → 일일 쿼터 완전 대체
- 사용자 기출문제 제출 → 포인트 적립 → 면접 이용 플라이휠 구축
- BYOK 사용자는 포인트 무관하게 무제한 이용

### 포인트 규칙
| 행위 | 포인트 |
|------|--------|
| 신규 가입 (웰컴) | +100P |
| 기출 기부 승인 | +100P |
| 피드백 작성 | +25P |
| 면접 1회 이용 | -50P |
| BYOK 사용자 | 차감 없음 |

---

## 2. 의존관계 분석

```
TASK-40 (포인트 인프라)
  |
  +-- AC#1: DB 테이블 + RPC     <-- 최우선, 모든 것의 기반
  +-- AC#2: 웰컴 포인트          <-- AC#1 이후
  +-- AC#5: 면접 시 50P 차감     <-- AC#1 이후, interview-server.mts 수정
  +-- AC#6: BYOK 면제            <-- AC#5와 함께
  +-- AC#3: 기출 승인 적립       <-- TASK-39 AC#6 (승인 로직) 이후
  +-- AC#4: 피드백 적립          <-- 피드백 기능 정의 후
  +-- AC#7: 마이페이지           <-- 모든 백엔드 완료 후
  +-- AC#8: 만료 없음            <-- 설계에 반영 (구현 불필요)

TASK-39 (크라우드소싱)
  |
  +-- AC#3: submitted_questions DB  <-- TASK-40 AC#1과 동시 진행 가능
  +-- AC#1: 제출 페이지 UI         <-- AC#3 이후
  +-- AC#7: 익명/공개 선택         <-- AC#1과 함께
  +-- AC#2: 홈페이지 CTA           <-- AC#1 이후
  +-- AC#4: 임베딩 자동 분류       <-- AC#3 이후
  +-- AC#5: 관리자 검수 탭         <-- AC#4 이후
  +-- AC#6: 승인 -> 문제은행 반영  <-- AC#5 이후 → TASK-40 AC#3 트리거
```

---

## 3. 구현 단계 (TDD)

### Phase 1: DB 인프라 (TASK-40 AC#1 + TASK-39 AC#3)

#### 3.1 마이그레이션: 포인트 시스템

파일: `supabase/migrations/20260313000000_points_system.sql`

```sql
-- user_points: 사용자 포인트 잔액
create table user_points (
  user_id uuid references auth.users primary key,
  balance integer not null default 0,
  total_earned integer not null default 0,
  total_spent integer not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- point_transactions: 포인트 거래 이력
create table point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  amount integer not null,          -- 양수=적립, 음수=차감
  type text not null,               -- welcome, question_submit, feedback, interview
  reference_id uuid,                -- 관련 엔티티 ID (session, question 등)
  description text,
  created_at timestamptz default now()
);

create index idx_pt_user on point_transactions (user_id, created_at desc);
create index idx_pt_type on point_transactions (type);

-- RLS
alter table user_points enable row level security;
alter table point_transactions enable row level security;

create policy "points_own_read" on user_points
  for select using (auth.uid() = user_id);

create policy "pt_own_read" on point_transactions
  for select using (auth.uid() = user_id);
```

#### RPC 함수: earn_points (원자적 적립)

```sql
create or replace function earn_points(
  p_user_id uuid,
  p_amount integer,
  p_type text,
  p_reference_id uuid default null,
  p_description text default null
)
returns integer  -- 적립 후 잔액 반환
language plpgsql
as $$
declare
  new_balance integer;
begin
  -- upsert user_points
  insert into user_points (user_id, balance, total_earned)
  values (p_user_id, p_amount, p_amount)
  on conflict (user_id)
  do update set
    balance = user_points.balance + p_amount,
    total_earned = user_points.total_earned + p_amount,
    updated_at = now()
  returning balance into new_balance;

  -- 이력 기록
  insert into point_transactions (user_id, amount, type, reference_id, description)
  values (p_user_id, p_amount, p_type, p_reference_id, p_description);

  return new_balance;
end;
$$;
```

#### RPC 함수: spend_points (원자적 차감)

```sql
create or replace function spend_points(
  p_user_id uuid,
  p_amount integer,
  p_type text,
  p_reference_id uuid default null,
  p_description text default null
)
returns integer  -- 차감 후 잔액, 잔액 부족 시 -1 반환
language plpgsql
as $$
declare
  current_balance integer;
  new_balance integer;
begin
  -- 현재 잔액 확인 (행 잠금)
  select balance into current_balance
  from user_points
  where user_id = p_user_id
  for update;

  if current_balance is null or current_balance < p_amount then
    return -1;  -- 잔액 부족
  end if;

  update user_points
  set balance = balance - p_amount,
      total_spent = total_spent + p_amount,
      updated_at = now()
  where user_id = p_user_id
  returning balance into new_balance;

  insert into point_transactions (user_id, amount, type, reference_id, description)
  values (p_user_id, -p_amount, p_type, p_reference_id, p_description);

  return new_balance;
end;
$$;
```

#### RPC 함수: get_point_balance

```sql
create or replace function get_point_balance(p_user_id uuid)
returns table (balance integer, total_earned integer, total_spent integer)
language sql stable
as $$
  select balance, total_earned, total_spent
  from user_points
  where user_id = p_user_id;
$$;
```

#### 3.2 마이그레이션: 크라우드소싱 제출 테이블

파일: `supabase/migrations/20260313000001_submitted_questions.sql`

```sql
-- submitted_questions: 사용자 제출 기출문제 (검수 대기)
create table submitted_questions (
  id uuid primary key default gen_random_uuid(),
  submitter_id uuid references auth.users not null,
  question text not null,
  difficulty text not null default 'junior',  -- junior/mid/senior
  company_name text,                           -- 자유 입력 기업명
  is_anonymous boolean default true,           -- 익명 여부
  status text not null default 'pending',      -- pending/approved/rejected
  -- 임베딩 처리 결과 (관리자 검수 시 참고)
  auto_category text,                          -- 자동 분류된 카테고리
  normalized_company text,                     -- 정규화된 기업명
  similarity_score real,                       -- 기존 문제 최대 유사도
  similar_question_id uuid,                    -- 가장 유사한 기존 문제 ID
  -- 검수 정보
  reviewed_by uuid references auth.users,
  reviewed_at timestamptz,
  reject_reason text,
  -- 승인 시 생성된 interview_questions ID
  approved_question_id uuid references interview_questions,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index idx_sq_status on submitted_questions (status);
create index idx_sq_submitter on submitted_questions (submitter_id);

alter table submitted_questions enable row level security;

-- 제출자는 자기 제출 조회 가능
create policy "sq_own_read" on submitted_questions
  for select using (auth.uid() = submitter_id);

-- 인증된 사용자는 제출 가능
create policy "sq_insert" on submitted_questions
  for insert with check (auth.uid() = submitter_id);
```

---

### Phase 2: 포인트 백엔드 (TASK-40 AC#1~6)

#### 2.1 Netlify Function: points.mts

파일: `netlify/functions/points.mts`

Actions:
- `balance`: 잔액 조회 (get_point_balance RPC)
- `history`: 이력 조회 (point_transactions, pagination)
- `earn`: 적립 (서버 내부 호출용, 향후 webhook)
- `spend`: 차감 (서버 내부 호출용)

#### 2.2 interview-server.mts 수정

현재:
```
check_and_increment_quota(user_id, 3)  →  429 "일일 한도 초과"
```

변경:
```
1. BYOK 헤더 확인 → 있으면 포인트 체크 건너뛰기
2. spend_points(user_id, 50, 'interview') 호출
3. 반환값 -1이면 → 402 "포인트 부족"
4. ALLOWED_EMAILS 화이트리스트 제거
```

#### 2.3 웰컴 포인트 (AC#2)

방식: session.mts의 create 액션에서 user_profiles upsert 시점에 체크

```
1. user_points에 해당 user_id가 없으면 (최초 사용)
2. earn_points(user_id, 100, 'welcome') 호출
```

Supabase Auth trigger 대신 애플리케이션 레벨에서 처리 (간결성).

---

### Phase 3: 크라우드소싱 백엔드 (TASK-39 AC#1~7)

#### 3.1 Netlify Function: submit-question.mts

Actions:
- `submit`: 문제 제출 (submitted_questions insert)
- `my-submissions`: 내 제출 목록 조회
- `review-list`: 관리자용 pending 목록 (ALLOWED_EMAILS 체크)
- `approve`: 승인 → interview_questions 복사 + earn_points(100P)
- `reject`: 반려 (reject_reason 기록)

#### 3.2 임베딩 처리 (AC#4)

제출 시 비동기 처리 또는 approve 시점에 처리:
- HF Inference API로 질문 임베딩 생성
- search_similar_chunks로 유사도 체크
- 카테고리 자동 분류: LLM 호출 (Anthropic API)
- 기업명 정규화: LLM 호출

MVP에서는 approve 시점에 동기 처리 (관리자 대기 가능).

---

### Phase 4: 프론트엔드 (TASK-40 AC#7 + TASK-39 AC#1,2)

#### 4.1 마이페이지 (`/interview/mypage`)
- 포인트 잔액 카드 (balance, total_earned, total_spent)
- 포인트 이력 리스트 (type별 아이콘, 날짜, 금액)
- 면접 히스토리 (기존 /interview/history 통합)
- 내 기출 제출 목록 (상태 표시: pending/approved/rejected)

#### 4.2 제출 페이지 (`/interview/submit`)
- 질문 본문 textarea
- 난이도 select (junior/mid/senior)
- 기업명 input (선택)
- 익명/공개 toggle (기본 익명)
- 로그인 필수 (미로그인 시 로그인 유도)

#### 4.3 홈페이지 CTA (AC#2)
- InterviewWidget 하단 또는 별도 섹션
- "실제 면접에서 받은 질문이 있나요? 공유하고 포인트를 받으세요!" 등

#### 4.4 관리자 검수 탭 (`/interview/questions` 내)
- "검수 대기" 탭 추가
- 자동 분류 결과 표시 (카테고리, 유사도, 정규화된 기업명)
- 승인/반려 버튼 + 반려 사유 입력

---

## 4. 테스트 전략 (TDD)

### Unit Tests (Vitest)

| 테스트 파일 | 대상 | 핵심 케이스 |
|------------|------|------------|
| `points.test.ts` | 포인트 유틸/타입 | 포인트 규칙 상수, 타입 검증 |
| `PointsWidget.test.tsx` | 마이페이지 UI | 잔액 표시, 이력 렌더링, 빈 상태 |
| `SubmitQuestion.test.tsx` | 제출 폼 UI | 필수 입력 검증, 제출 성공/실패, 로그인 체크 |
| `QuestionReview.test.tsx` | 검수 UI | 승인/반려 플로우, 자동 분류 결과 표시 |

### Integration Tests (Netlify Function mock)

| 테스트 파일 | 대상 | 핵심 케이스 |
|------------|------|------------|
| `points-api.test.ts` | points.mts | balance 조회, history pagination |
| `interview-server-points.test.ts` | interview-server.mts | 포인트 차감, 잔액 부족 402, BYOK 면제 |
| `submit-question-api.test.ts` | submit-question.mts | 제출, 승인→문제은행 복사+포인트 적립, 반려 |

---

## 5. 파일 변경 요약

### 신규 파일
```
supabase/migrations/20260313000000_points_system.sql
supabase/migrations/20260313000001_submitted_questions.sql
netlify/functions/points.mts
netlify/functions/submit-question.mts
src/pages/interview/mypage.astro
src/pages/interview/submit.astro
src/components/PointsBalance.tsx
src/components/PointsHistory.tsx
src/components/SubmitQuestionForm.tsx
src/components/QuestionReviewTab.tsx
src/schemas/points.ts
```

### 수정 파일
```
netlify/functions/interview-server.mts    -- 쿼터 → 포인트 전환
netlify/functions/session.mts             -- 웰컴 포인트 지급
src/pages/index.astro                     -- CTA 추가
src/components/QuestionList.tsx           -- 검수 탭 추가
src/components/InterviewChat.tsx          -- 포인트 잔액 표시, 부족 시 안내
```

### 삭제 대상 (포인트 전환 후)
```
-- interview-server.mts에서 제거:
DAILY_QUOTA_LIMIT 상수
ALLOWED_EMAILS 화이트리스트 (포인트 시스템으로 대체)
check_and_increment_quota RPC 호출
```

---

## 6. 위험 요소 및 완화

| 위험 | 영향 | 완화 |
|------|------|------|
| 포인트 RPC 동시성 이슈 | 중복 차감/적립 | FOR UPDATE 행 잠금 + 단일 트랜잭션 |
| 임베딩 API 실패 | 자동 분류 불가 | graceful degradation, 관리자 수동 분류 가능 |
| ALLOWED_EMAILS 제거 시 무분별 접근 | 서버 키 비용 증가 | 포인트 차감이 자연스러운 rate limit 역할 |
| 웰컴 포인트 중복 지급 | 포인트 인플레이션 | user_points PK unique + upsert로 방지 |

---

## 7. 구현 순서 (TDD 사이클)

```
Phase 1  [DB]
  RED:   포인트 RPC 타입/스키마 테스트 작성
  GREEN: 마이그레이션 SQL 작성
  REFACTOR: 스키마 정리

Phase 2  [Backend - Points]
  RED:   points.mts API 테스트 작성
  GREEN: points.mts 구현
  RED:   interview-server.mts 포인트 차감 테스트
  GREEN: 쿼터 → 포인트 전환 구현
  RED:   웰컴 포인트 테스트
  GREEN: session.mts 웰컴 포인트 구현
  REFACTOR: ALLOWED_EMAILS 제거, 쿼터 코드 정리

Phase 3  [Backend - Crowdsourcing]
  RED:   submit-question.mts API 테스트
  GREEN: submit-question.mts 구현
  RED:   승인 → 문제은행 복사 + 포인트 적립 테스트
  GREEN: approve 로직 구현
  REFACTOR: 임베딩 자동 분류 통합

Phase 4  [Frontend]
  RED:   마이페이지 컴포넌트 테스트
  GREEN: 마이페이지 구현
  RED:   제출 폼 컴포넌트 테스트
  GREEN: 제출 페이지 구현
  RED:   검수 탭 테스트
  GREEN: 검수 탭 구현
  REFACTOR: 홈페이지 CTA, InterviewChat 포인트 연동
```
