# Backend 테스트 규칙 — Phase 2 (AI 면접 시스템)

> **적용 시점**: Phase 2 착수 후. backend.md와 동일하게 현재는 대상 코드가 없다.

## 프레임워크

- Cloudflare Workers: **Vitest + `@cloudflare/vitest-pool-workers`** (Workers 런타임에서 실행)
- 로컬 통합 검증: `wrangler dev` — KV/Vectorize 바인딩은 로컬 시뮬레이터 사용

## 필수 테스트 대상 (우선순위)

1. **인증 게이팅** (ADR-023) — 키 없음/만료/위조 각각의 거부 경로. 4계층 각각 독립 검증
2. **rate limit / 비용 상한** (ADR-024) — 한도 도달 시 차단, 카운터 리셋 경계.
   비용이 걸린 로직이므로 경계값 테스트 필수
3. **모델 tier 분기** (ADR-024) — 관리자/체험 키별 모델 선택
4. RAG 검색 파이프라인은 계약 테스트 수준 (Vectorize 자체를 검증하지 않는다)

## 목킹 경계

- **외부 경계만 목킹**: Claude API, Vectorize 원격 호출
- 우리가 작성한 인증·rate limit·분기 로직은 실물로 테스트
- Claude API 호출을 실제로 하는 테스트는 CI에서 금지 (비용) — 별도 수동 태그로 분리

## 금지 사항

- 단위 테스트에서 실 네트워크 호출
- `Thread.sleep`류 타이밍 의존 (rate limit 테스트는 시간 주입으로)
- 시크릿 실값을 테스트 픽스처에 포함
