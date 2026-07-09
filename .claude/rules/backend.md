# Backend 규칙 — Phase 2 (AI 면접 시스템)

> **적용 시점**: Phase 2 착수 후. 현재(Phase 1.5) 이 저장소에 백엔드 코드는 없다.
> Phase 1.5 작업 중 백엔드성 코드를 추가하려 한다면 그 자체가 스코프 위반 신호다.

## 확정된 아키텍처 결정 (ADR 요약)

구현 전 해당 ADR 원문을 반드시 읽는다 (`ADR.md`).

| 결정 | ADR | 요지 |
|------|-----|------|
| 인증 | ADR-023 | 키 기반 게이팅 + 4계층 방어. **DB 미도입 원칙** — 키·세션은 Workers KV |
| 비용 통제 | ADR-024 | 2-tier 다이내믹 모델 + rate limit (카운터는 Workers KV) |
| RAG | ADR-026 | Cloudflare Vectorize + 4-phase 면접 플로우 (pgvector 아님) |
| DB | ADR-027 | GCP e2-micro PostgreSQL — 면접 구현 시점에 셋업, 그 전까지 무DB |
| 벤더 종속 | ADR-028 | Cloudflare exit strategy 준수 — 이탈 비용을 높이는 결정은 ADR로 기록 |
| 배포 경계 | — | 블로그(blog.chan99k.dev)는 SSG 유지, 동적 기능은 interview.chan99k.dev로 분리 |

## 원칙

- **블로그 SSG를 오염시키지 않는다** — 백엔드는 Workers/별도 서브도메인에 격리.
  `next.config.ts`의 `output: 'export'`를 바꾸는 결정은 ADR 선행 필수
- 상세 API 계약은 `API_DESIGN.md`, 면접 플로우는 `AI_INTERVIEW_SYSTEM.md` 참조 —
  단 두 문서는 Phase 2 착수 시 ADR-023~029 확정 사항과 대조·갱신 후 사용한다
- Claude API 호출부는 비용 상한(ADR-024)의 rate limit을 우회할 수 없는 구조로 작성
- 시크릿(API 키, 면접 키 시드)은 Workers secret/환경변수로만 — 코드·커밋 포함 금지
