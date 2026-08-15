# freeplay 진입 재설계 — 설계 문서

> **폐기 (2026-08-15).** 이 문서가 설계한 익명 freeplay tier는 구현 직전에 뒤집혔다 —
> IP당 일 5턴은 IP 하나당의 상한이지 전체 상한이 아니어서, 분산 요청 앞에서는 전역 월
> 예산이 유일한 방어선이 된다. 현행 설계는 **ADR-036**(owner + reviewer 2-tier, 익명은
> 모델 호출 0)과 **ADR-034**(단일 오리진 — 크로스오리진 리다이렉트 설계 무효)다.
> 아래 본문은 이력 보존용이며 따라 구현하지 않는다.

> **상태**: 폐기 (2026-08-15) — 설계 확정 2026-07-30, 구현 미착수
> **선행**: 신규 ADR (ADR-023/024 대조) — 익명 tier 추가는 인증 모델 변경이므로 ADR 선행 필수 (backend.md)
> **배경**: 2026-07-27 persona-review(ceo/cto/cpo)가 현재 "KeyGate-first" 진입의 급소로
> "체험 키 장벽이 채용 담당자를 문전박대"를 지목, freeplay 재설계로 수렴.

## 목표

채용 담당자·지인이 **작성자에게 연락하지 않고** 지원서에 실린 링크만으로 AI 면접을
체험한다. 동시에, 탈락시킨 담당자가 그 링크를 **무기한 우려먹지 못하도록** 토큰을
바운드한다. 핵심 원칙: *유출을 막는 것*이 아니라(공개 문서라 어차피 새어나감)
*유출돼도 가치가 고갈되게* 한다.

## 비목표 (YAGNI)

- RAG 개인화 (ADR-026 Phase 3)
- Opus 다이내믹 모델 분기 (MVP는 Sonnet 단일, ADR-024)
- 이메일 수집 / 셀프서브 가입 (작성자가 피하려는 수동 브로커링)
- 애널리틱스 대시보드 (토큰 tag 사용 로그만)
- 턴별 모델 tier 분기

## ASIS — 현재 (KeyGate-first)

```
방문자 → [checking] localStorage 키 확인
       → 없으면 [KeyGate] 체험키 수동 입력 요구  ← 급소: 키 없는 담당자 문전박대
       → POST /api/trial/verify → HttpOnly 쿠키 발급
       → [Chat]
owner  → localStorage 키 자동 진입(무마찰)
통제   → 키별 rate limit(일/월) + 전역 월 15,000원 hard cap
```

현재 구현 사실 (읽어서 확인):
- `middleware/auth.ts` — `trial_token` 쿠키 서명 검증 → `key` 설정
- `middleware/rate-limit.ts` — `KeyRecord.dailyLimit/monthlyLimit` 기준 COUNTERS KV 카운트
- `routes/trial.ts` — `/api/trial/verify`: KEYS KV 조회 → 서명 토큰 쿠키 발급 (TTL 24h)
- `lib/budget.ts` — `BUDGET_LIMIT_KRW=15000`, `COST_PER_TURN_KRW=25`(Sonnet 정액), 월 hard cap
- `web/src/App.tsx` — phase: checking → gate → chat
- `KeyRecord = { key, tier, dailyLimit, monthlyLimit }` (KEYS KV)

## TOBE — 3-tier freeplay

```
평문 URL      blog.chan99k.dev            → 익명 freeplay  (IP당 일 5턴)
초대 링크      blog.chan99k.dev/?invite=…  → 리뷰어         (총 15턴 AND 21일, 먼저 걸리는 것)
owner        localStorage 키             → 무제한(admin 20/일·150/월, 기존 유지)
                                    ─────────────────────────
모든 tier 합산 → 전역 월 15,000원 hard cap (기존 backstop 유지)
```

## 진입 플로우 (Flow 1 — 브랜드 도메인 경유)

```
[지원서]  blog.chan99k.dev/?invite=<token>
   │
   ▼  blog 랜딩(SSG) — client 컴포넌트가 ?invite 읽어 "면접 시작" CTA href에 이어붙임
   │  (평문 방문이면 CTA는 그냥 interview.chan99k.dev)
   ▼
interview.chan99k.dev/?invite=<token>   (SPA)
   ├ ?invite 있음   → POST /api/trial/verify(token) → 쿠키+localStorage 저장 → URL 정리 → Chat
   ├ localStorage   → verify → resume → Chat            (owner·리뷰어 재방문)
   └ 둘 다 없음(익명) → [시작] CTA → Turnstile → POST /api/freeplay-session → Chat
         └ 5턴 소진 → 인라인 안내 "리뷰어 링크가 있으면 붙여넣기 / 더 원하면 연락"
```

### 크로스오리진 제약 (설계 핵심)

`blog.chan99k.dev`와 `interview.chan99k.dev`는 **서로 다른 오리진**이다(backend.md 격리
원칙). localStorage는 오리진별 격리 → 블로그에서 저장한 토큰을 interview 앱은 못 읽는다.
따라서 "랜딩에 저장 후 리다이렉트"는 불가. **토큰은 리다이렉트 URL로 interview 오리진까지
실려가, 거기서 localStorage/쿠키에 안착**한다. 블로그 측 역할은 CTA href에 `?invite`를
이어붙이는 client 컴포넌트 하나뿐(SSG 유지, 서버 로직 없음).

### 진입 단순화

기존 `checking` 프레임과 `KeyGate` 수동 입력 화면 **제거** — 익명 진입(freeplay) 또는
invite/localStorage 자동 재개 2경로로 단순화.

## 초대 토큰 설계

```
토큰 = sign({ k: keyId, exp: 만료unix }, TOKEN_SIGNING_SECRET)   ← 기존 sign/verify 재사용
KV KEYS[keyId] = {
  key: keyId,
  tier: "reviewer",
  tag: "회사명",           // 어느 공고에서 왔는지 추적
  totalLimit: 15,          // 총량 상한(리셋 없음)
  totalUsed: 0,
  expiresAt: <21일 후>,
  revoked: false,
}
```

**발급**: `scripts/mint-invite.mjs <회사태그>`
1. `keyId` 생성 (crypto.randomUUID)
2. KV KEYS 레코드 put (wrangler kv key put --binding KEYS)
3. 토큰 서명 (exp = now + 21d)
4. 출력: `https://blog.chan99k.dev/?invite=<token>` → 지원서에 붙여넣기

공고마다 새 토큰 → **회사별 추적(tag)** + **개별 폐기(revoked=true)** 가능.

## Anti-abuse 4계층

| 계층 | 익명 | 리뷰어 | owner |
|------|------|--------|-------|
| 1 진입 | Turnstile 1회 | 서명 검증(위조 불가) + 미폐기/미만료 | localStorage 키 |
| 2 카운터 | `FREEPLAY:{ip}` 일 5 (일 리셋) | `total:{keyId}` 총 15 + 21일 만료 | 일 20 / 월 150 |
| 3 턴당 입력 | 4,000 토큰 (전 tier 공통, 기존) | ← | ← |
| 4 전역 예산 | 월 15,000원 hard cap (전 tier 합산, 기존) | ← | ← |

떨어뜨린 담당자가 계속 눌러도 **총 15턴 또는 21일이면 죽은 링크**. 시간이 아니라
총량으로 끊으므로 "우려먹기" 시나리오가 원천 차단된다.

## 백엔드 변경

| 파일 | 변경 |
|------|------|
| `routes/freeplay.ts` | **신규** `POST /api/freeplay-session` — Turnstile 검증 → 익명 세션 발급(IP 바운드 쿠키) |
| `routes/trial.ts` | invite 토큰 검증으로 확장 — 서명 + KV(미폐기·미만료·잔여 확인) |
| `middleware/auth.ts` | 3-tier 해석 — 익명 IP 세션 / 리뷰어 / owner |
| `middleware/rate-limit.ts` | tier 분기 — 익명 IP·일 / 리뷰어 total+만료 / owner 일·월 |
| `lib/turnstile.ts` | **신규** Turnstile siteverify (외부 경계, 목킹 대상) |
| `types.ts` | `KeyRecord`에 `tag/totalLimit/totalUsed/expiresAt/revoked` 추가, `tier` 확장 |
| `wrangler.toml` | `TURNSTILE_SECRET` 시크릿 추가 (FREEPLAY/total 카운터는 COUNTERS KV 재사용) |

세션 계약(`POST /api/interview/sessions`, `/:id/messages`)은 기존 유지 — auth 미들웨어가
tier를 해석하고 rate-limit이 tier별로 분기하므로 라우트 시그니처 변경 없음.

## 프론트 변경

| 파일 | 변경 |
|------|------|
| `web/src/App.tsx` | checking/gate 제거 → invite 캡처 / localStorage 재개 / 익명 freeplay 분기 |
| `web/src/screens/KeyGate.tsx` | **제거** (수동 키 입력 폐기) |
| `web/src/screens/Freeplay.tsx` | **신규** — 시작 CTA + Turnstile 위젯 + 5턴 소진 인라인 안내 |
| `web/src/lib/keyStore.ts` | invite 토큰도 저장하도록 확장(기존 owner 키 패턴 재사용) |
| blog(SSG) 랜딩 | CTA가 `?invite`를 interview URL로 이어받는 client 컴포넌트 1개 |

## 설정 값 (초기, 보수적)

| 항목 | 값 | 근거 |
|------|-----|------|
| 익명 IP 일 상한 | 5턴 | 맛보기(한 사이클 6~8턴 미만 → 리뷰어 링크 유도) |
| 리뷰어 총량 | 15턴 | ADR-024 체험 일일값 = 60분 심층 1회분 |
| 리뷰어 만료 | 21일 | 채용 사이클 |
| 전역 예산 | 15,000원/월 | 기존 hard cap 유지 |
| 턴당 입력 | 4,000 토큰 | 기존 |

## 테스트 전략 (backend-testing.md)

- tier별 인증 게이팅 거부 경로 — 익명(Turnstile 실패)/리뷰어(만료·폐기·서명위조)/owner(무효 키)
- rate limit 경계값 — 익명 IP 6번째 턴, 리뷰어 16번째 턴, 만료 경계, owner 일/월 경계
- Turnstile은 **외부 경계라 목킹** (실 네트워크 호출 금지, CI 비용 0)
- budget cap — 전역 15,000원 도달 시 전 tier 차단
- 우리가 작성한 인증·분기 로직은 실물 테스트 (Vitest + workers pool)

## 미해결 / 후속

- 신규 ADR 작성 (ADR-023/024 대조, 익명 tier·Turnstile·토큰 만료 결정 기록)
- 프로비저닝: Turnstile site/secret 키 발급, KV placeholder → 실 ID (Terraform)
- 전환 퍼널 측정 배선 (CTA 클릭 → 도착 → 대화, 토큰 tag 로그) — 최소 구현
- 발급 스크립트 UX (회사 tag 관리, 폐기 명령)
- checking 프레임 제거 시 owner 재방문의 로딩 UX 정의
```
