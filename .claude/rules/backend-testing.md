# Backend 테스트 규칙 — 면접 Worker

> 2026-08-15 갱신. 현재 108건 / 16파일이 돌고 있다 (`cd workers/interview && npx vitest run`).

## 프레임워크

- Cloudflare Workers: **Vitest + `@cloudflare/vitest-pool-workers`** (Workers 런타임에서 실행)
- 로컬 통합 검증: `wrangler dev` — KV 바인딩은 로컬 시뮬레이터 사용

## 필수 테스트 대상 (우선순위)

1. **인증 게이팅** (ADR-036) — 토큰 없음/만료/위조/회수 각각의 거부 경로.
   reviewer 토큰으로 owner 경로에 닿지 못하는 tier 격리도 함께
2. **rate limit / 비용 상한** (ADR-024 개정 036) — 총량·만료 경계값, owner 면제.
   비용이 걸린 로직이므로 경계값 테스트 필수
3. **프롬프트 인젝션 차단** (ADR-037) — 클라이언트가 보낸 `question`·`messages`가
   무시되고 서버가 id로 재해석한 질문만 세션에 들어가는지
4. RAG 검색 파이프라인은 계약 테스트 수준 (Vectorize 자체를 검증하지 않는다). 미착수

## 목킹 경계

- **외부 경계만 목킹**: Claude API, Vectorize 원격 호출
- 우리가 작성한 인증·rate limit·분기 로직은 실물로 테스트.
  유스케이스는 in-memory 어댑터로 검증한다(ADR-035가 이걸 가능하게 만든 이유다)
- Claude API 호출을 실제로 하는 테스트는 CI에서 금지 (비용) — 별도 수동 태그로 분리

## 로컬에서 검증할 수 없는 것

- **스트리밍 정상 경로** — 실 `ANTHROPIC_API_KEY`가 필요하다. Claude SSE를 목킹한
  통합 테스트가 대신 덮으며, 실측은 첫 배포 후 초대 왕복 1회로 한다
- **Cloudflare Access 게이팅** — 실 Access 애플리케이션이 필요하다.
  워커는 JWT 검증만 테스트하고, "Access가 그 경로에 실제로 걸렸는가"는 배포 후 실측

## 운영 스크립트

`scripts/*.mjs`는 wrangler 서브프로세스에 의존해 vitest로 감싸기 어렵다.
로컬 KV에 픽스처를 시드해 수동 확인한다 — 자동 회귀망이 없다는 사실을 인지하고 쓴다.

## 금지 사항

- 단위 테스트에서 실 네트워크 호출
- `Thread.sleep`류 타이밍 의존 (rate limit 테스트는 시간 주입으로)
- 시크릿 실값을 테스트 픽스처에 포함
