# ADR — chan99k's blog 설계 의사결정 이력

> 2026-06-07 ~ 2026-06-08 대화를 통해 도출된 디자인·기술 의사결정 기록.
> 형식: ADR (Architecture Decision Record) — 맥락 → 선택지 → 결정 → 근거 → 파생 결정.

---

## ADR-001. 블로그 리빌드 방향: 바닥부터 재설계

**상태**: 확정

**맥락**
기존 블로그(`chan99k.github.io`)는 "Atmospheric Minimalism" 테마, sky blue 팔레트, glassmorphism, Newsreader/Inter 폰트 스택이었으나 디자인 시스템이 마음에 들지 않고 블로그도 제대로 동작하지 않았다.

**결정**
기능 목록은 유지하되 디자인·브랜드 가이드라인을 전면 재설계한다. 기존 스택(Astro + React + Tailwind + Supabase)은 유지한다.

**근거**
- 기존 디자인 시스템이 개인 브랜드와 맞지 않음
- 스택은 이미 합리적이므로 교체보다 리디자인이 효율적

---

## ADR-002. 블로그 기능 범위

**상태**: 확정

**결정**: 아래 기능 모두 포함

| 기능 | 비고 |
|------|------|
| 정적 블로그 (Markdown/MDX) | |
| 댓글 | Giscus (GitHub Discussions) |
| 프로젝트 쇼케이스 | 인터랙티브 제품 소개 랜딩 + 기술 포스팅 + 시각화 |
| 개인용 AI 모의면접 | Claude API |
| Cmd+K 전역 검색 | |
| 계층형 카테고리 + 태그 시스템 | |
| 조회수 시스템 | |
| 복습 이메일 (Leitner Box) | 스페이스드 리피티션 |
| 다크 모드 | |
| About 페이지 | |
| 쉬운 콘텐츠 작성 워크플로우 | |

**근거**: 개인 학습 반복 이벤트 루프 + 채용 포트폴리오 역할을 동시에 수행해야 함.

---

## ADR-003. 인프라 구성: Cloudflare + GCP 조합

**상태**: 확정

**맥락**
- Cloudflare 도메인을 이미 소유 중
- PostgreSQL을 직접 운영하는 경험을 포트폴리오에 포함하고 싶음
- 가능한 한 $0 인프라 구성 원함
- GCP 서울 리전(asia-northeast3) VM을 운영 중이었으나 과금 여부 불명확

**선택지**
1. Cloudflare Pages 단독 (정적 + Workers) + Supabase BaaS
2. **Cloudflare Pages/Workers + GCP e2-micro PostgreSQL (US Always Free 리전)**
3. Cloudflare Pages + GCP Cloud Run + Cloud SQL

**결정**: 선택지 2

**근거**
- GCP e2-micro Always Free는 `us-west1` / `us-central1` / `us-east1` **한정** — 서울(asia-northeast3)은 무료 아님
  - 서울에서 과금이 없었던 것은 $300 트라이얼 크레딧이 마스킹했기 때문
- Cloudflare Tunnel로 정적 IP 없이 터널링 → 공인 IP 비용($7/month) 절약
- R2 오브젝트 스토리지 10GB 무료 + 제로 egress → `pg_dump` 백업 최적
- PostgreSQL 직접 운영 경험을 포트폴리오에 활용 가능

**파생 결정**
- GCP VM을 서울에서 US 리전으로 이전 필요 (별도 작업)
- DB 백업: `pg_dump` cron → Cloudflare R2
- Cloudflare Tunnel 설정 필요

---

## ADR-004. 프레임워크: Next.js 15 + React + TypeScript + Tailwind CSS

**상태**: 확정 (2026-06-08 재결정 — Astro에서 변경)

**결정**: Next.js 15 (App Router) + React + TypeScript + Tailwind CSS

**선택지 비교**

| | Next.js 15 | Astro + React islands | SvelteKit |
|---|---|---|---|
| 풀스택 학습 가치 | ★★★★★ | ★★★ (React 부분 사용) | ★★★★ |
| Server Actions / API | ✅ 내장 | △ Workers 별도 구성 | ✅ 내장 |
| SSG 네이티브 | △ (Velite로 보완) | ✅ 최적화 | ✅ |
| 동적 기능 통합 | ✅ 자연스러움 | △ Workers 분리 | ✅ |
| 취업 시장 가치 | ★★★★★ | ★★★ | ★★★ |
| Cloudflare 배포 | ✅ (어댑터 필요) | ✅ | ✅ |

**근거**

1. **학습 목표**: 블로그를 프론트/풀스택 학습 징검다리로 활용. Astro + React islands는 React를 "부분적으로만" 경험 → Next.js에서 React 사고방식을 완전히 흡수하는 것이 이력서·채용 관점에서 유리.

2. **동적 기능 비중**: 이 블로그는 순수 SSG 사이트가 아님.
   ```
   정적(SSG):  MDX 포스트, 카테고리/태그 페이지
   동적:       AI 모의면접(Claude API), 조회수(DB), Cmd+K 검색,
               Leitner Box 이메일(크론), Giscus 댓글
   ```
   동적 기능이 절반 가까이 → Next.js의 통합 강점이 더 발휘됨.

3. **SSG 확장성 우려 해소**: Next.js 15는 아래 세 도구로 Astro에 준하는 SSG 성능 달성.

**SSG·하이드레이션 전략**

```
[ISR — Incremental Static Regeneration]
  포스트 1000개 블로그에서 글 1개 수정 시:
  - 기본 SSG: 전체 재빌드
  - ISR:      해당 페이지만 온디맨드 재생성
  
  export const revalidate = false          // 영구 캐시
  revalidatePath('/blog/[slug]')           // 특정 페이지만 갱신

[React Server Components — 하이드레이션 최소화]
  블로그 포스트 본문 = 읽기 전용 → 클라이언트 JS 불필요
  RSC: 서버에서 HTML 생성 후 종료, hydration 없음
  결과: Giscus·조회수 위젯 등 상호작용 요소만 선택적 hydrate
  → Astro islands와 동일한 효과를 RSC로 달성

[PPR — Partial Prerendering (Next.js 15)]
  한 페이지 안에서 정적/동적 혼합:
  +---------------------------+
  |  정적 shell (빌드 타임)   |  즉시 렌더
  |  [동적: 조회수]  ⟳        |  Suspense 스트리밍
  |  [동적: 추천글]  ⟳        |
  +---------------------------+
```

**Cloudflare 배포 시 ISR 처리**

ISR은 Node.js 서버가 필요하나 Cloudflare Pages는 edge runtime.
- 해결: `@opennextjs/cloudflare` 어댑터 사용
- ISR 캐시 → Cloudflare KV에 저장
- Next.js 15 공식 지원

**콘텐츠 관리 (MDX)**

Astro Content Collections 수준의 DX를 위해 Velite 사용:
- MDX 파싱, frontmatter 타입 자동 생성
- 빌드 타임 콘텐츠 검증

**파생 결정**
- 레포: `chan99k-blog` (신규 독립 레포, 기존 chan99k.github.io 유지, 레퍼런스용)
- 배포: Cloudflare Pages + `@opennextjs/cloudflare` 어댑터
- 콘텐츠: Velite (MDX + frontmatter 타입 생성)
- Astro 경험이 필요하다면 별도 사이드 프로젝트로 분리

---

## ADR-005. 라이트 모드 배경색: #FCFDFF

**상태**: 확정

**맥락**
기존 배경 `#F4F4F4` (베이지) → 교체 대상.
순수 흰색은 너무 차갑고, 기존 베이지는 네이비 팔레트와 어울리지 않음.

**탐색 과정**

| 단계 | 탐색 범위 | 파일 |
|------|-----------|------|
| 1차  | #FAFBFF(1방울) / #F6F8FD(2방울) / #F0F4FB(3방울) | bg-compare.html |
| 2차  | #FDFEFF(0.3방울) / #FCFDFF(0.5방울) / #FBFCFF(0.7방울) / #FAFBFF | bg-subtle.html |

**결정**: `#FCFDFF` (0.5방울 네이비)

**근거**
- 1차 비교 후 "오히려 순수 흰색이 가장 낫다"는 피드백 → 더 미세한 범위 재탐색
- "0.69방울"로 요청 → 0.5방울(#FCFDFF)이 가장 가까운 선택지
- 자세히 보지 않으면 흰색처럼 보이는 수준 = 의도한 subtlety

---

## ADR-006. 타이포그래피: JetBrains Mono + IBM Plex Sans KR + Pretendard

**상태**: 확정

**맥락**
영문 헤딩 폰트로 DM Serif Display, JetBrains Mono, Playfair Display 비교.
한글 폴백 폰트로 IBM Plex Sans KR, Nanum Square Neo, Pretendard, Noto Sans KR, Gothic A1 비교.

**탐색 과정**

| 파일 | 비교 대상 |
|------|-----------|
| font-compare.html | DM Serif Display vs JetBrains Mono vs Playfair Display |
| ko-font-compare.html | IBM Plex Sans KR / Nanum Square Neo / Pretendard / Noto Sans KR / Gothic A1 |

**결정**
```
--font-heading: 'JetBrains Mono', 'IBM Plex Sans KR', monospace;
--font-body:    'Pretendard', 'IBM Plex Sans KR', sans-serif;
--font-code:    'JetBrains Mono', monospace;
```

**근거**
- **JetBrains Mono**: 코드 에디터 연상, developer identity의 핵심 표현. 세리프·산세리프보다 개성 있음
- **IBM Plex Sans KR**: JetBrains Mono에 한글 글리프 없음 → 폴백 필수. IBM Plex 시리즈는 JetBrains와 동일한 "developer brand" 철학, 기하학적 구조가 잘 어울림
- **Pretendard**: 한국어 본문 가독성에 최적화됨. 이미 레거시 블로그에서 사용 중

---

## ADR-007. 로고: chan99k + italic 's' 두 버전 시스템

**상태**: 확정

**맥락**
chan99k's — 소유격(chan99k의) + 서버(server) 중의어. 이 중의성을 로고에서 시각적으로 표현하고자 함.

**탐색 과정**
logo-compare.html에서 A~H 8가지 변형 탐색:
- A. 단색 네이비
- **B. Apostrophe Accent** — chan99k Bold + `'s` italic + 네이비 강조
- C. Weight Contrast
- D. Dark Mode 버전
- E. Underline Accent
- F. Size + Italic Contrast
- G. Badge/Pill
- H. With Tagline

**결정**: B안 기반 + 라이트/다크 두 버전

```css
/* 공유 */
.logo { font-family: 'JetBrains Mono'; font-weight: 700; letter-spacing: -0.02em; }
.logo .apos-s { font-weight: 400; font-style: italic; }

/* 라이트 */
.logo-light         { color: #1E2231; }
.logo-light .apos-s { color: #1B2B5E; }

/* 다크 */
.logo-dark          { color: #F0EDE6; }
.logo-dark .apos-s  { color: #7B9FD4; }
```

**근거**
- B안: `'s`를 이탤릭+네이비로 분리해 소유격/서버 중의성을 시각적으로 힌트
- 다크 모드에서 `'s`를 `#7B9FD4`로 밝혀 대비 유지 (원래 #1B2B5E는 다크 배경에서 안 보임)

---

## ADR-008. Landing Page 구조: Scrollytelling

**상태**: 확정

**맥락**
랜딩 페이지에서 "AI 면접 + 포트폴리오 쇼케이스 + About Me"를 어떻게 배치할지 결정 필요.

**결정**

```
뷰포트 1: AI 면접 채팅 인터페이스 (전체 화면)
     ↓ scroll
뷰포트 2: "// chan99k is a / 백엔드 개발자, / 기록하는 사람, / & 파고드는 사람."
          (GSAP ScrollTrigger pin + scrub, 라인별 순차 reveal)
     ↓ scroll
뷰포트 3~N: 프로젝트 쇼케이스 (프로젝트별 full-screen, scroll snap)
            → 요약 카드 클릭 → 포스팅 개요 → 상세 포스팅
```

**근거**
- 레퍼런스 1(SW): 레이아웃 구조 참고 (대부분 페이지)
- 레퍼런스 2(ST): 타이포그래피 + 포인트 컬러 사용 방식 참고 (랜딩 헤딩)
- 토스 공채 페이지 스타일의 "줄을 당기는" 스크롤 애니메이션
- GSAP ScrollTrigger `pin` + `scrub: true` → 스크롤 위치 연동 파랄락스

---

## ADR-009. 팔레트: Navy-Charcoal

**상태**: 확정

**결정**

| 토큰 | 라이트 | 다크 |
|------|--------|------|
| bg-base | #FCFDFF | #171C2A |
| bg-surface | #FFFFFF | #1E2231 |
| accent | #1B2B5E | #7B9FD4 |
| text-primary | #1E2231 | #F0EDE6 |

**근거**
- 기존 레거시 블로그의 navy-950 `#171C2A`, navy-900 `#1E2231` 계승
- 베이지(`#F4F4F4`) 계열 완전 제거 → 네이비 계열로 통일
- 다크 모드 accent는 라이트 모드의 네이비를 밝혀 대비 유지

---

## ADR-010. 실제 설치 버전 확인 및 Next.js 16 채택

**상태**: 확정 (2026-06-08)

**맥락**
`create-next-app@latest` 실행 결과 예상(v15)과 달리 Next.js 16이 설치됨.
AGENTS.md에 "This is NOT the Next.js you know — breaking changes" 경고 포함.

**실제 설치 버전**

| 패키지 | 버전 |
|--------|------|
| next | 16.2.7 |
| react / react-dom | 19.2.4 |
| tailwindcss | 4.3.0 |
| @tailwindcss/postcss | 4.3.0 |
| velite | 0.3.1 |
| typescript | ^5 |

**Next.js 16 주요 변경사항 (v15 대비)**

| 항목 | v15 | v16 |
|------|-----|-----|
| 미들웨어 파일명 | `middleware.ts` | `proxy.ts` |
| Turbopack | experimental | 기본값 |
| PPR API | `unstable_ppr` | `ppr` (안정화) |
| Cache Components | 없음 | 신규 (ISR 대체 가능) |

**결정**: v16 그대로 채택

**근거**
- 신규 프로젝트 시작이므로 마이그레이션 이슈 없음
- App Router / RSC / Server Actions 패턴은 v15와 동일
- Cache Components는 블로그 조회수·콘텐츠 캐싱에 유리
- 인터넷 v15 예제 참조 시 `middleware.ts` → `proxy.ts` 치환 필요함을 인지

**프로젝트 위치**
`/Users/chan99/chan99k-workspace/projects/chan99k-blog`

---

---

## ADR-011. 실시간 통신: SSE + Vercel AI SDK (WebSocket 기각)

**상태**: 확정 (2026-06-08)

**맥락**
AI 모의면접 채팅은 LLM 스트리밍 응답이 필요하다.
후보 프로토콜로 WebSocket, SSE, REST polling 세 가지를 검토했다.

**선택지 비교**

| | WebSocket | SSE | REST polling |
|---|---|---|---|
| LLM 스트리밍 적합성 | △ (양방향이나 단방향 스트림에 과함) | ✅ 단방향 스트림에 최적 | ✗ 청크 단위 수신 불가 |
| Cloudflare Workers 지원 | ✗ Durable Objects 필요 | ✅ 네이티브 지원 | ✅ |
| 인프라 비용 | Durable Objects 과금 | 무료 | 무료 |
| 클라이언트 구현 | 수동 | Vercel AI SDK `useChat` 자동 처리 | 수동 폴링 루프 |
| 연결 재개 | 수동 구현 | Vercel AI SDK 내장 | 불필요 |

**결정**: SSE + Vercel AI SDK (`streamText` + `useChat`)

**근거**
- Cloudflare Workers에서 WebSocket 상태 유지는 Durable Objects가 필수 → 추가 비용 및 복잡도 발생
- LLM 응답은 서버→클라이언트 단방향 스트림이므로 WebSocket의 양방향성이 불필요
- Vercel AI SDK가 SSE 파싱·재연결·스트림 재개를 자동 처리
- `LanguageModelV4` 인터페이스로 provider 교체 시 모델 문자열 1줄만 변경

**파생 결정**
- 채점 API(`POST /api/interview/sessions/[id]/finish`)는 202 Accepted + 폴링 패턴 채택 (채점 5개 서브에이전트 × LLM 호출 = 10~30초, Workers timeout 초과 방지)
- 직접 Anthropic SDK 대신 `@ai-sdk/anthropic` 사용 → 추후 OpenAI/Gemini 실험 가능

---

## ADR-012. Vercel AI SDK vs 직접 Anthropic SDK

**상태**: 확정 (2026-06-08)

**맥락**
LLM 호출 방식으로 `@anthropic-ai/sdk` 직접 호출과 `ai` + `@ai-sdk/anthropic` 두 가지를 검토했다.

**핵심 차이**

| 항목 | 직접 Anthropic SDK | Vercel AI SDK |
|------|-------------------|---------------|
| Provider 교체 | 코드 전면 수정 | 모델 문자열 1줄 교체 |
| SSE 구성 | 수동 | `toDataStreamResponse()` 자동 |
| 클라이언트 | fetch + 수동 파싱 | `useChat` hook |
| 스트림 재개 | 직접 구현 | 내장 지원 |
| `onFinish` DB 저장 | 별도 구현 | 콜백 제공 |
| Tool use 포맷 | Anthropic 전용 | 통일된 인터페이스 |

**결정**: Vercel AI SDK

**근거**
- 채점 모델(haiku)과 면접 모델(opus)을 분리 운영할 때 추상화가 유리
- `onFinish` 콜백이 스트리밍 완료 후 DB 저장 시점을 보장
- 면접 시스템 실험 단계에서 모델 교체 실험 가능성이 높음

---

## ADR-013. Kotlin/Spring 백엔드 추가 여부

**상태**: 확정 (2026-06-08) — Phase 1에서는 추가하지 않음

**맥락**
RDB(PostgreSQL) 관리, 복잡한 비즈니스 로직(채점 집계, 임베딩 파이프라인)을 위해 Kotlin/Spring 백엔드 추가를 검토했다.

**검토 결과**

추가 이유:
- Spring Batch 경험 있음 → 임베딩 대량 재처리 배치에 적합
- 복잡한 채점 로직이 Next.js Route Handler에 몰리면 fat lambda 안티패턴
- Flyway 마이그레이션 관리는 Spring Boot에서 안정적

추가하지 않는 이유:
- GCP e2-micro 1대에 Spring Boot까지 올리면 메모리 한계 (512MB)
- Cloudflare Edge → Spring 왕복 레이턴시 추가
- 1인 블로그 + AI 면접 규모에서 Route Handler + Postgres direct 연결로 충분

**결정**: Phase 1에서 Spring 백엔드 전체 추가 없음. 단, **임베딩 생성 배치만 Spring Boot로 분리** 가능 (Cloud Run serverless, 비용 $0에 수렴)

**파생 결정**
- CRUD/세션/채점 API: Next.js Route Handler → PostgreSQL 직접 연결
- 임베딩 배치: 추후 필요 시 Spring Boot + Cloud Run으로 분리 (현재는 Route Handler로 처리)

---

## ADR-014. 콘텐츠 아키텍처: Velite 컬렉션 구조

**상태**: 확정 (2026-06-08)

**맥락**
MDX 콘텐츠를 타입 안전하게 관리하고, 빌드 타임에 frontmatter 검증이 필요했다.
Velite 0.3.1을 채택한 상태에서 컬렉션 구조를 설계했다.

**결정**: 2개 Velite 컬렉션 + 1개 숨김 폴더

```
content/
├── posts/**/*.mdx     -- Post 컬렉션 (기술 블로그 포스팅)
└── projects/*.mdx     -- Project 컬렉션 (프로젝트 쇼케이스)

.interview/
└── personas/*.md      -- Velite 밖, fs.readFileSync로 LLM에 직접 주입
```

**Post frontmatter 스펙**

| 필드 | 타입 | 필수 | 기본값 | 비고 |
|------|------|------|--------|------|
| title | string | ✅ | - | max 100자 |
| summary | string | ✅ | - | max 300자 |
| publishedAt | isodate | ✅ | - | "2026-01-15" |
| category | enum | ✅ | - | backend/database/infrastructure/algorithm/career/retrospective/frontend |
| tags | string[] | ✅ | - | 1~10개 |
| status | enum | ✅ | draft | published/draft |
| featured | boolean | - | false | |
| updatedAt | isodate | - | - | |
| coverImage | string | - | - | /images/... 경로 |

slug, toc, readingTime, wordCount, code, permalink는 Velite가 빌드 타임에 자동 생성.

**구현 이슈 및 해결**

`s.slug()` 는 frontmatter 검증기로, 파일명에서 자동 파생하지 않음.
`s.custom()` + `ctx.meta.path`를 이용한 `computedSlug` 스키마로 파일명 → slug 자동 추출:

```typescript
const computedSlug = s
  .custom<string | undefined>((val) => val === undefined || typeof val === 'string')
  .transform((value, ctx: any) => {
    if (value) return value
    const filePath: string = ctx.meta?.path ?? ''
    return filePath.replace(/^.*\/([^/]+)\.[^.]+$/, '$1')
  })
```

결과: 파일명 = URL이 되어 slug를 frontmatter에 명시할 필요 없음.

**근거**
- personas를 Velite로 관리하면 컬렉션이 추가되고 타입이 생성되나, 실제로는 LLM 시스템 프롬프트로 직접 주입하는 마크다운 파일
- Hermes 에이전트 프로젝트의 `~/.hermes/profiles/*/SOUL.md` 패턴을 참조 → 숨김 폴더가 "시스템 설정"을 표현하는 관용적 방식

---

## ADR-015. AI 면접관 페르소나 저장 위치: .interview/personas/

**상태**: 확정 (2026-06-08)

**맥락**
AI 면접관 페르소나 파일(SOUL.md 스타일)의 위치를 결정했다.
후보로 `content/personas/`, `config/personas/`, `.interview/personas/` 세 가지를 검토했다.

**선택지 비교**

| 위치 | 성격 표현 | Velite 포함 | 비고 |
|------|----------|------------|------|
| `content/personas/` | 콘텐츠처럼 보임 | ✅ (불필요) | 독자가 읽는 콘텐츠가 아님 |
| `config/personas/` | 설정처럼 보임 | ✗ | 가시적 설정 폴더 |
| `.interview/personas/` | 시스템 설정 | ✗ | 숨김 폴더 관용 |

**결정**: `.interview/personas/`

**근거**
- 페르소나는 사용자가 읽는 콘텐츠가 아닌 LLM 시스템 프롬프트 설정
- Hermes 프로젝트(`~/.hermes/SOUL.md`, `~/.hermes/profiles/*/SOUL.md`)가 동일한 패턴 사용 — 숨김 폴더는 "백그라운드 시스템 설정"의 관용적 표현
- Velite 컬렉션 불필요 → `fs.readFileSync`로 직접 읽어 LLM에 주입
- frontmatter YAML 제거 → 마크다운 본문 자체가 시스템 프롬프트

**API 사용 방식**

```typescript
import { readFileSync } from 'fs'
import path from 'path'

function loadPersona(id: string): string {
  return readFileSync(
    path.join(process.cwd(), '.interview/personas', `${id}.md`),
    'utf-8'
  )
}
```

---

## ADR-016. 경쟁적 멀티에이전트 구현 패턴 채택

**상태**: Accepted

**맥락**

단일 에이전트 구현은 다음과 같은 한계를 갖는다:
- 첫 번째 해법에 고착되는 경향 (path dependency)
- 설계 선택지를 충분히 탐색하지 못함
- 버그나 스타일 충돌을 사전에 발견하기 어려움
- 모델의 확률적 특성상 결과 품질이 불안정할 수 있음

Wave 1 구현 단계에서 품질 보장과 설계 선택지 비교를 위해 새로운 패턴이 필요했다.

**결정**: 태스크당 3개 에이전트를 격리된 git worktree에서 병렬 실행, 결과 비교 후 혼합 채택

**구현 방식**

```
태스크 선정 (4개)
    ↓
각 태스크 × 3 Sonnet 에이전트 (총 12 에이전트)
    ↓
격리된 git worktree에서 독립 구현
    ↓
Opus 오케스트레이터가 결과 비교 분석
    ↓
사용자가 최종 혼합 채택 결정
```

**Wave 1 실행 데이터**

- **태스크**: T-0.1 (Velite 카테고리), T-2.1 (Logo 컴포넌트), T-2.3 (Footer 컴포넌트), T-3.1 (Typography @theme)
- **토큰 소비**: 총 ~360K (12 에이전트 × ~30K)
- **결과**: 4개 태스크 모두 단일 에이전트 결과를 그대로 채택하지 않고 2~3개 에이전트의 장점을 혼합

**발견된 차이 예시**

| 태스크 | 주요 차이점 |
|--------|-----------|
| T-0.1 | 디렉터리 리네임 vs 유지 (2:1 분할) |
| T-2.1 | 폰트 참조 계층 (`--font-jetbrains-mono` 직접 vs `--font-heading` 토큰), 스타일링 방식 (Tailwind vs inline) |
| T-2.3 | styled-jsx vs Tailwind, 코드 코멘트 카피 3종, **패딩 역전 버그 발견** |
| T-3.1 | 네이밍 전략 (제네릭 vs 컨텍스트), **Tailwind 충돌 발견**, 레이아웃 토큰 포함 여부 |

**결과 (Consequences)**

장점:
- **설계 선택지 다양화**: 동일한 요구사항에 대해 2~3가지 유효한 접근법 확보
- **버그 조기 발견**: T-2.3 패딩 역전, T-3.1 Tailwind 충돌 등 단일 에이전트가 놓친 이슈 포착
- **혼합 최적해**: 각 에이전트의 장점을 조합하여 단일 에이전트보다 우수한 결과 생성
- **확률적 불확실성 완화**: 3개 샘플 비교로 모델 출력의 분산 감소

단점:
- **토큰 비용 3배**: 단일 에이전트 대비 3배의 API 비용 발생
- **비교 분석 오버헤드**: Opus 오케스트레이터의 비교 분석 및 사용자 결정 시간 추가
- **worktree 관리 복잡도**: 12개 격리 환경 생성/정리 필요

**적용 가이드라인**

다음과 같은 태스크에 이 패턴을 적용한다:

| 적용 O | 적용 X |
|--------|--------|
| 디자인 시스템 초기 설계 (토큰, 컬러, 타이포그래피) | 단순 CRUD 구현 |
| 아키텍처 결정이 필요한 태스크 (API 설계, 스키마 설계) | 기존 패턴이 명확한 반복 작업 |
| 여러 유효한 접근법이 존재하는 태스크 (레이아웃 구조) | 명세가 deterministic한 버그 수정 |
| 초기 구현 품질이 후속 작업에 영향을 미치는 태스크 | 실험적 프로토타입 |
| 보안/성능 critical한 구현 | 문서 작성 |

**실행 트리거**

- 태스크가 위 "적용 O" 범주에 해당하고
- 토큰 비용(3배)을 감당할 수 있으며
- 단일 에이전트의 첫 번째 해법에 확신이 없을 때

---

## ADR-017. Wave 1 — Logo, Footer, Typography 토큰 경쟁 구현 결과

**상태**: 확정 (2026-06-08)

**맥락**

Wave 1은 첫 경쟁적 멀티에이전트 실행으로 4개 태스크(T-0.1 Velite 카테고리, T-2.1 Logo, T-2.3 Footer, T-3.1 Typography @theme)에 각 3개 Sonnet 에이전트를 배치했다.

**결정**

모든 태스크에서 단일 에이전트 결과를 그대로 채택하지 않고 2~3개 에이전트의 장점을 혼합 채택했다.

주요 발견:
- T-0.1: content 디렉터리 구조에서 2:1로 기존 유지를 선택
- T-2.1: `--font-heading` 토큰 참조가 `--font-jetbrains-mono` 직접 참조보다 유지보수성 우수
- T-2.3: Agent C에서 패딩 역전 버그 발견 → 경쟁 패턴의 품질 보장 효과 입증
- T-3.1: Tailwind v4 @theme 블록 내 네이밍에서 충돌 사례 발견

**근거**

경쟁 패턴의 핵심 가치는 단일 최적해 선택이 아닌 다양한 접근법의 장점 조합이다. 각 에이전트가 제시한 서로 다른 설계 선택지를 비교함으로써:
- 유지보수성 우수한 토큰 참조 계층 식별 (T-2.1)
- 단일 에이전트가 놓친 버그 발견 (T-2.3 패딩 역전)
- Tailwind v4 특성 이해도 차이 드러남 (T-3.1 네이밍 충돌)

**파생 결정**

- `--font-heading` 토큰을 도입하여 폰트 참조 계층 추가 → 유지보수성 향상
- Footer 패딩 버그 사전 차단 → 품질 보장
- Tailwind v4 @theme 네이밍 규칙 확립 → 향후 충돌 방지

**커밋**: 188a370

---

## ADR-018. Wave 2 — 빌드 파이프라인, 콘텐츠 헬퍼, Nav, 디자인 토큰

**상태**: 확정 (2026-06-08)

**맥락**

Wave 2는 4개 태스크(T-0.2 Velite JSDoc, T-1.1 content.ts draft 필터, T-2.2 Nav 라우팅, T-3.2 shadow/radius 토큰)를 경쟁 패턴으로 실행했다.

**선택지**

각 태스크별 3개 에이전트의 주요 차이점:

- **T-0.2 Velite JSDoc**: A(상세 JSDoc) vs B(간략 주석) vs C(타입 중심)
- **T-1.1 draft 필터**: A(필터 함수) vs B(헬퍼 유틸) vs C(status 필드 직접 참조)
- **T-2.2 Nav**: A(라우팅만) vs B(라우팅 + active 상태) vs C(라우팅 + active + 반응형)
- **T-3.2 shadow/radius**: A(네이티브 shadow) vs B(golden glow 무드등) vs C(다층 shadow)

**결정**

- **T-0.2**: Agent A 채택 (JSDoc 품질)
- **T-1.1**: Agent C 채택 (draft 필터 로직)
- **T-2.2**: Agent C + B 혼합 (Nav 라우팅 + active 상태 판별)
- **T-3.2**: Agent B 채택 (golden glow shadow 무드등 컨셉 + radius-xl)

**근거**

- JSDoc 상세도는 Velite 스키마처럼 빌드 도구 코드에서 특히 중요
- draft 필터는 status 필드를 직접 참조하는 것이 명확성과 유지보수성 우수
- Nav는 라우팅뿐 아니라 active 상태 표시가 UX에 필수
- 다크모드 shadow에 "무드등(따뜻한 간접조명)" 컨셉 도입 → rgba(245, 197, 130) 골든 톤이 차별화된 브랜드 경험 제공

**파생 결정**

- 무드등(따뜻한 간접조명) 컨셉이 다크모드 shadow의 기본 방향으로 확정 → rgba(245, 197, 130) 골든 톤
- Nav는 sticky + backdrop-filter: blur(8px) 패턴 채택
- radius-xl 토큰 추가로 카드/모달 등 대형 컨테이너 대응

**커밋**: e2bb2f6, 09e5526 (레이아웃 수정)

---

## ADR-019. Wave 3 — Metadata 유틸, MDX 컴포넌트, About 페이지 + 리뷰 피드백

**상태**: 확정 (2026-06-08)

**맥락**

Wave 3는 metadata.ts, mdx-components, Callout/MdxImage, About 페이지를 구현하고, 4인 페르소나(CTO/CEO/이승건/권은비) 2라운드 리뷰를 수행했다.

**선택지**

리뷰에서 식별된 8개 Critical/Major 이슈:

1. **SITE_URL 하드코딩** (Critical, 보안) — 환경변수화 필요
2. **generatePostMetadata(undefined) 미방어** (Critical, 안정성) — null check 필요
3. **Anchor 외부 링크 rel 누락** (Major, 보안) — noopener noreferrer 자동 추가
4. **MdxImage props spread** (Major, 보안) — XSS 방어 필요
5. **Callout tone별 색상 미분화** (Major, UX) — note/warning/success 색상 분리
6. **코드블록 색상 하드코딩** (Major, 유지보수성) — CSS 변수화
7. **다크모드 shadow opacity 부족** (Major, 가시성) — 4~8% → 10~16% 상향
8. **email 주소 불일치** (Minor) — kjkj5868@gmail.com 통일

**결정**

8개 이슈 모두 해소했다.

주요 수정사항:
1. SITE_URL 하드코딩 → `process.env.NEXT_PUBLIC_SITE_URL` 환경변수화 (보안)
2. generatePostMetadata(undefined) 방어 로직 추가 (안정성)
3. Anchor 외부 링크 `rel="noopener noreferrer"` 자동 추가 (보안)
4. MdxImage props spread 제거 → 허용 속성만 추출 (XSS 방어)
5. Callout tone별 색상 분화: note(accent), warning(yellow-500), success(green-600)
6. 코드블록 색상 CSS 변수화: `--color-code-bg`, `--color-code-text`
7. 다크모드 shadow opacity 4~8% → 10~16% 상향 (무드등 가시성)
8. email 주소 불일치 수정

**근거**

- SITE_URL 환경변수화는 배포 환경별(dev/staging/prod) URL 분리 필수
- XSS 방어는 외부 콘텐츠(MDX) 렌더링에서 최우선 보안 요구사항
- 다크모드 shadow의 무드등 컨셉은 가시성이 확보되어야 의미 있음
- 4인 페르소나 리뷰는 다양한 관점(기술/비즈니스/UX/보안) 커버

**파생 결정**

콘텐츠 관련 지적(빈 홈, 블로그 글 부재, About 추상성)은 Phase 1 스코프 밖으로 분류 — 직접 글 작성 후 배포 예정

**커밋**: 91a0a1e, 38a9637

---

## ADR-020. Wave 4 — 다크모드 토글, 블로그 목록/상세 페이지 경쟁 구현 결과

**상태**: 확정 (2026-06-08)

**맥락**

Wave 4는 3개 태스크(T-3.3 다크모드 2개, T-4.1 블로그 목록 3개, T-4.2 블로그 상세 3개)에 총 8개 에이전트를 배치했다.

**선택지 비교**

- **T-3.3 다크모드**:
  - Agent A: localStorage + class 토글 (`[data-theme="dark"]`)
  - Agent B: data-theme + cookie (SSR 동기화)
  → Agent A 채택. cookie 방식은 SSG(output: 'export')에서 불필요한 복잡도.

- **T-4.1 블로그 목록**:
  - Agent A: 카테고리 단일 선택 탭
  - Agent B: 다중 필터 (카테고리 + 태그)
  - Agent C: 검색 포함
  → Agent A 채택. MVP 단계에서 단순한 단일 선택 탭이 적정 기능.

- **T-4.2 블로그 상세**:
  - Agent A: MDX + prev/next nav + 한국어 날짜
  - Agent B: ToC 사이드바
  - Agent C: 시리즈 네비게이션
  → Agent A 기반 + Agent B의 TableOfContents 선택적 통합.

**결정**

- ThemeProvider: React Context + light/dark/system 3-way 순환
- FOUC 방지: `<head>` 인라인 `<script>`로 hydration 전 data-theme 세팅
- globals.css: `@media (prefers-color-scheme: dark)` → `[data-theme="dark"]` 전환
- blog/[slug]: 본문 + ToC 사이드바 반응형 레이아웃 (lg 이상에서 표시)
- Nav: 데스크탑/모바일 테마 토글 (sun/moon/monitor SVG 아이콘)

**근거**

- SSG(output: 'export')에서는 서버 cookie가 무의미 → localStorage가 적합
- `suppressHydrationWarning`으로 서버/클라이언트 불일치 허용 (인라인 스크립트가 DOM을 먼저 수정하므로)
- ToC는 긴 기술 글의 탐색성을 크게 개선하나 모바일에서는 화면 낭비 → 데스크탑 전용
- 단일 선택 탭은 MVP 단계의 적정 기능 — 다중 필터는 콘텐츠 볼륨이 증가한 후 추가 검토

**파생 결정**

- `[data-theme="dark"]` 셀렉터를 globals.css 전역 스타일에 적용
- system 테마는 `prefers-color-scheme` 미디어쿼리로 자동 감지
- ToC는 `<aside>` 태그 + `lg:block hidden` 반응형 처리

**커밋**: 714a20c

---

## 아티팩트 목록

| 파일 | 내용 | 결정 연결 |
|------|------|-----------|
| `font-compare.html` | DM Serif Display / JetBrains Mono / Playfair Display 비교 | ADR-006 |
| `ko-font-compare.html` | 한글 폰트 5종 비교 | ADR-006 |
| `logo-compare.html` | 로고 A~H 8가지 변형 | ADR-007 |
| `logo-final.html` | 최종 로고 시스템 (라이트/다크, 크기별, Nav 컨텍스트, Spec 표) | ADR-007 |
| `bg-compare.html` | 배경색 1~3방울 vs 베이지 비교 | ADR-005 |
| `bg-subtle.html` | 배경색 0.3~0.7방울 정밀 비교 | ADR-005 |
