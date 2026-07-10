# ROADMAP.md — chan99k's Blog

> Implementation roadmap with phase definitions, timeline, and session planning.
> Based on PRD.md Wave parallelization and INFRA.md architecture.

---

## Phase Overview

```
Phase 1: Static Blog MVP          ████████████████░░░░  2026-06-08 ~ 06-22 (2 weeks)
Phase 1.5: Content Authoring      ░░░░████████████████  After deployment
Phase 2: Dynamic Features         ░░░░░░░░░░░░████████  After 5 posts published
```

| Phase | Scope | Entry Criteria | Exit Criteria |
|-------|-------|---------------|---------------|
| **1** | SSG blog + Cloudflare Pages | PRD/INFRA/ROADMAP finalized | blog.chan99k.dev live, sample posts rendering |
| **1.5** | Content authoring (5+ posts, 1+ project) | Phase 1 deployed | 5 technical posts + 1 project showcase published |
| **2** | AI interview, view counts, comments, analytics | Phase 1.5 complete | interview.chan99k.dev live |

---

## Phase 1 — Static Blog MVP

### Constraints

- **Duration**: 14 days (2026-06-08 ~ 2026-06-22)
- **Daily capacity**: 2~3 hours (parallel with other projects)
- **Total budget**: ~28~42 hours
- **21 tasks across 6 Waves**

### Session Plan

> Each session = 1 Wave. ~2~3 hours per session.
> Sub-agents handle parallelizable tasks within each Wave.

```
Week 1 (06-09 ~ 06-13)
├── Session 1:  Wave 1 — Schema + Foundational Components
├── Session 2:  Wave 2 — Build Validation + Content Helpers + Nav + Typography
├── Session 3:  Wave 3 — Metadata + Layout Integration + MDX + About
└── Buffer day

Week 2 (06-16 ~ 06-20)
├── Session 4:  Wave 4 — Dark Mode + Blog/Project Pages + SEO
├── Session 5:  Wave 5 — Home Page + Project Detail + Deploy + 404
├── Session 6:  Wave 6 — Final QA + Launch
└── Buffer days (06-21 ~ 06-22)
```

### Wave Detail

#### Wave 1 — Schema & Foundational Components
**Estimated time**: 1~2 hours (4 parallel tasks)

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-0.1 | velite.config.ts categories + content migration | Easy | velite.config.ts, content/**/*.mdx |
| T-2.1 | Logo component | Easy | src/components/Logo.tsx |
| T-2.3 | Footer component | Easy | src/components/Footer.tsx |
| T-3.1 | Typography scale → globals.css @theme | Easy | src/app/globals.css |

**Blocker risk**: Low. All tasks touch independent files.

---

#### Wave 2 — Build Validation + Core Infrastructure
**Estimated time**: 2~3 hours (4 parallel tasks)

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-0.2 | Build pipeline config (split build confirmed) | Easy | next.config.ts, package.json |
| T-1.1 | Content helpers (published filter, types) | Easy | src/lib/content.ts |
| T-2.2 | Nav component (mobile hamburger) | Medium | src/components/Nav.tsx |
| T-3.2 | Color token verification | Easy | src/app/globals.css |

**Blocker risk**: Low. T-0.2 split build approach confirmed — no exploration needed, just configuration.

**Critical path**: T-0.2 sets the build command (`velite build && next build`) for all subsequent waves.

---

#### Wave 3 — Layout Assembly + MDX
**Estimated time**: 2~3 hours (4 parallel tasks)

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-1.2 | Metadata utilities | Easy | src/lib/metadata.ts |
| T-2.4 | layout.tsx Nav+Footer integration | Easy | src/app/layout.tsx |
| T-4.3 | MDX components + mdx-components.tsx | Medium | src/components/mdx/*, mdx-components.tsx |
| T-6.2 | /about page | Easy | src/app/about/page.tsx |

**Blocker risk**: Low. Independent file ownership.

---

#### Wave 4 — Pages + Dark Mode
**Estimated time**: 3~4 hours (5 parallel tasks, includes 2 Hard tasks)

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-3.3 | Dark mode toggle (hydration-safe) | **Hard** | ThemeToggle.tsx, globals.css, layout.tsx, Nav.tsx |
| T-4.1 | /blog listing + PostCard | Medium | src/app/blog/page.tsx, PostCard.tsx |
| T-4.2 | /blog/[slug] detail (Velite MDX render) | **Hard** | src/app/blog/[slug]/page.tsx |
| T-5.1 | /projects listing + ProjectCard | Easy | src/app/projects/page.tsx, ProjectCard.tsx |
| T-7.2 | SEO (robots.ts, sitemap.ts) | Easy | src/app/robots.ts, sitemap.ts |

**Blocker risk**: Medium. T-3.3 modifies layout.tsx (shared file) but other tasks don't touch it. T-4.2 is the most complex single task (MDX rendering + TOC + prev/next).

**Mitigation**: If Wave 4 exceeds session time, T-7.2 can slip to Wave 5.

---

#### Wave 5 — Home + Deploy
**Estimated time**: 2~3 hours (4 parallel tasks)

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-5.2 | /projects/[slug] detail | Medium | src/app/projects/[slug]/page.tsx |
| T-6.1 | Home page (featured posts/projects) | **Hard** | src/app/page.tsx |
| T-7.1 | Cloudflare Pages deployment | Medium | Cloudflare dashboard, DNS |
| T-7.3 | 404 page | Easy | src/app/not-found.tsx |

**Blocker risk**: Medium. T-7.1 requires Cloudflare dashboard access. T-6.1 depends on PostCard and ProjectCard from Wave 4.

---

#### Wave 6 — QA & Launch
**Estimated time**: 1~2 hours

| Task | Description | Difficulty | Files |
|------|------------|------------|-------|
| T-7.4 | Final visual QA | Easy | No code changes (verification only) |

**Checklist**:
- [ ] Chrome / Safari / Firefox rendering
- [ ] Mobile responsive (375px, 768px, 1024px)
- [ ] Dark mode toggle persistence
- [ ] All sample posts render with code highlighting
- [ ] blog.chan99k.dev accessible
- [ ] chan99k.dev redirects to blog.chan99k.dev
- [ ] OG tags render in social preview
- [ ] Lighthouse score > 90 (Performance, Accessibility)

---

### Critical Path

```
T-0.1 → T-0.2 → (build pipeline confirmed)
                      |
                      +→ T-1.1 → T-1.2 → T-4.2 (blog detail)
                      |
                      +→ T-7.1 (deployment)

Longest chain: T-0.1 → T-0.2 → T-1.1 → T-1.2 → T-4.2 → T-7.4
               Wave 1   Wave 2   Wave 2   Wave 3   Wave 4   Wave 6
```

T-0.2 build split is confirmed — no longer a blocking risk. The highest remaining risk is T-4.2 (MDX rendering complexity).

### Risk Mitigation

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| Turbopack + Velite incompatible | **Resolved** | N/A | Split build confirmed (`velite build && next build`). No longer a risk. |
| Dark mode hydration issues | Medium | T-3.3 delayed | Use `suppressHydrationWarning` + inline script pattern |
| MDX rendering edge cases | Medium | T-4.2 delayed | Limit Phase 1 to basic MDX (no exotic components) |
| Cloudflare Pages build failure | Low | Deployment blocked | Local build verification before pushing |
| Daily time < 2 hours | Medium | Timeline slips | Use buffer days, reduce Wave parallelism |

---

## Phase 1.5 — Content Authoring

### Entry Criteria

- blog.chan99k.dev live and rendering
- At least 1 sample post visible

### Content Pipeline (2026-07-10 확정 — "to be finalized" 종료)

| # | 포스트 | 카테고리 | 상태 | Exit 조건 |
|---|--------|---------|------|----------|
| 1 | Spring 멱등성 설계 (spring-idempotency-design) | spring | draft (퇴고 대기) | 대안 비교·측정치 점검 → **발행 1호** |
| 2 | 도메인 소유 UUID와 Hibernate (hibernate-domain-owned-uuid) | spring | draft (초안 완성도 높음) | 마스킹 네이밍 정리, 트레이드오프 퇴고 → 발행 |
| 3 | @Transactional self-invocation (spring-transactional-self-invocation) | spring | draft (글감 단계) | 글 구성안 따라 본문 완성 → 발행 |
| 4 | (TBD — kotlin 또는 infra) | kotlin/infra | 미착수 | 글감 선정 → 초고 → 발행 |
| 5 | (TBD — infra 또는 java) | infra/java | 미착수 | 글감 선정 → 초고 → 발행 |
| P | Giftify 프로젝트 쇼케이스 | project | draft (본문 완성) | 퇴고 → draft 해제 |

카테고리 커버 목표(3/6)를 위해 4·5번은 spring 외 카테고리에서 선정한다.

### Timeline (2026-07-10 ~ 2026-07-31, 3주)

| Week | Target | Milestone |
|------|--------|----------|
| W1 (07-10 ~ 07-14) | 멱등성 포스트 퇴고·발행 | **첫 발행 포스트** |
| W2 (07-15 ~ 07-21) | UUID + self-invocation 발행, Giftify draft 해제 | 누적 3편 + 프로젝트 1건 |
| W3 (07-22 ~ 07-31) | 4·5번째 포스트 발행 | Phase 1.5 완료 (5 posts + 1 project) |

Exit: **2026-07-31까지 5 posts + 1 project 발행** — 이 기준으로 주간 검증한다.

---

## Phase 2 — Dynamic Features

### Entry Criteria

- Phase 1.5 complete (5+ posts, 1+ project)
- ADR-023 ~ ADR-029 decided — 충족 (2026-06-11, 아래 Architecture Decisions 참조)

### Scope (2026-07-10 축소 — RAG/DB/다이내믹 모델은 Phase 3로 재분류)

Phase 2는 **MVP만** 담는다. AI 면접은 정형 질문 풀 + 전체 블로그 글 컨텍스트
직접 주입(RAG 없이, Sonnet 단일)으로 시연 가능한 최소 형태를 만든다.
근거: ADR-026 후속 재분류 노트 — RAG 트리거(글 30편)는 Phase 2 기간 내 도달 불가.

| Feature | Subdomain | Priority |
|---------|-----------|----------|
| Giscus comments | blog.chan99k.dev | **Done** — Phase 1.5 중 선행 구현 (94d3f67) |
| AI mock interview MVP (질문 풀 + 전체 컨텍스트) | blog.chan99k.dev | High — ADR-023 인증 + ADR-024 비용(Sonnet 단일) |
| View count system | blog.chan99k.dev | Medium (requires Workers + KV) |
| Cmd+K search | blog.chan99k.dev | Low (needs content volume) |
| GSAP landing animation | blog.chan99k.dev | Low (nice-to-have) |
| GA4 analytics | blog.chan99k.dev | Low (add when traffic matters) |
| 이미지 최적화 파이프라인 (ADR-029) | blog.chan99k.dev | P2.3 Polish — 포스트 10편 또는 이미지 20개 초과 시 착수 |
| Leitner Box | TBD | Low (usage viability uncertain) |

### Architecture Decisions — 확정 완료 (2026-06-11)

Phase 2 선행 설계 결정은 모두 확정됐다. 구현 시 해당 ADR 원문을 따른다.
(초기 계획의 ADR-016~020 번호는 실제 기록 시 ADR-023~029로 재배번됨)

Phase 2에서 구현하는 것:

1. ADR-023: 인증 전략 — 키 기반 게이팅 + 4계층 방어 (Cookie 설정 플로우 보강본)
2. ADR-024: AI 면접 비용 상한 — rate limit (초기 Sonnet 단일, 다이내믹 분기는 Phase 3)
3. ADR-029: 이미지 최적화 — P2.3 Polish, 트리거 조건 충족 시

설계만 확정, 구현은 Phase 3:

4. ADR-026: AI 면접 RAG — Cloudflare Vectorize + 4-phase 플로우 (글 30편 트리거)
5. ADR-027: DB 호스팅 — GCP e2-micro PostgreSQL (RAG/SaaS 단계에서 셋업)
6. ADR-028: Cloudflare exit strategy (운영 참조 문서 — 구현 대상 아님)

### Timeline

- Not scheduled — depends on hiring outcome and availability
- Estimated: 4~8 weeks after Phase 1.5

---

## Phase 3 — Personalization & Scale

2026-07-10 신설 — 기존 Phase 2.2(Personalization)를 승격. ADR-026 후속 재분류 참조.

### Entry Criteria

- Phase 2 MVP 운영 중 (AI 면접 시연 가능 상태)
- 발행 글 30편 도달 (RAG 트리거) — 또는 전체 컨텍스트 주입의 토큰 한계 실측 도달

### Scope

| Item | ADR | 내용 |
|------|-----|------|
| Vectorize RAG 파이프라인 | ADR-026 | 임베딩 생성 + 코사인 검색 + 맞춤 질문 |
| DB 셋업 | ADR-027 | GCP e2-micro PostgreSQL |
| 2-tier 다이내믹 모델 | ADR-024 | Opus/Sonnet 턴 분기 (비용 40% 절감) |
| 독립 SaaS 검토 | ADR-026 | interview.chan99k.dev + Supabase 마이그레이션 |

---

## Session Handoff Protocol

At the end of each session:

1. Record completed Wave and any incomplete tasks
2. Note blockers or decisions needed
3. Update this ROADMAP with actual progress
4. Next session starts from the next Wave

### Progress Tracker

| Wave | Target Session | Status | Notes |
|------|---------------|--------|-------|
| Wave 1 | Session 1 | Done | Logo, Footer, Typography 토큰 (188a370) |
| Wave 2 | Session 2 | Done | 빌드 파이프라인, Nav, 컨텐츠 헬퍼 (e2bb2f6) |
| Wave 3 | Session 3 | Done | metadata, MDX, About + 4-persona 리뷰 8건 수정 (91a0a1e, 38a9637) |
| Wave 4 | Session 4 | Done | 다크모드(B안), 블로그 목록(C안), 블로그 상세(A안) — 3-agent 경쟁 채택 |
| Wave 5 | Session 5 | Done | 프로젝트 목록(B안), 홈 페이지(B안), SEO, 404 — 3-agent 경쟁 채택 |
| Wave 6 | Session 6 | Done | Cloudflare Pages 배포 + Lighthouse QA (A11y 96, BP 100, SEO 100) |

### Phase 1.5 Progress (2026-07-10 기준)

- 발행 포스트: **0/5** — spring-idempotency-design은 draft로 퇴고 대기
- 발행 프로젝트: **0/1** — Giftify 본문 작성 완료, draft 해제 대기
- 선행 구현: Giscus 댓글, draft 지원, draft 메타데이터 누출 가드, `/about` → `/about-me`, feed.xml
- 상세 현황 추적: `.claude/rules/prd.yaml`

---

*Last updated: 2026-07-10 — Phase 1.5 진행 중 (문서 드리프트 정리)*
*Timeline: Phase 1 완료 2026-06-09, Phase 1.5 post-deployment, Phase 2 after 5 posts*
