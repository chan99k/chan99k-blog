# 하위 프로젝트 2 - 그래프와 약점 스케줄링, Kotlin 백엔드 등장 - 설계

> 작성 2026-09-29. 정본은 `2026-09-17-interview-coach-platform-problem-definition.md`이며
> 이 문서는 그 로드맵 2단계의 설계다. 2026-09-06 설계(superseded)가 재판단하라고 넘긴
> 항목 4건을 §4에서 처리한다.
>
> **착수 게이트 미통과 상태에서 쓴 설계다.** §9를 먼저 읽을 것.

---

## 1. 무엇을 푸는가

정본 §9 Epic 2가 요구하는 것은 둘이다.

```
US-4  한 개념에서 막히면 그 개념이 걸린 글 전부가 복습 대상이 된다
US-5  코치 기록은 나만 본다
```

지금 워커는 글을 순환(cyclic)으로 고른다. 막힘이 기록돼도 다음 선택에 영향을 주지 않는다.
US-4는 **막힘을 개념 단위로 남기고, 그 개념을 약점 점수로 바꾸고, 선택이 그 점수를 보게
하는 것**이다. US-5는 그 기록이 공개 데이터와 다른 저장 경계에 있어야 한다는 뜻이다(FR-8).

## 2. 범위

### 2.1 한다

- `backend/` 에 Kotlin 백엔드를 세운다. 별도 호스트네임, Bearer 토큰 (정본 §7.1)
- 막힘의 개념 단위 영속, 약점 점수, 약점 우선 선택
- 코치 경계와 공개 경계를 처음부터 다른 저장 경계에 둔다
- ADR 신규 1건, 개정 3건 (§8)
- rulebook 에 backend 레이어를 넣기 위한 변경안 작성 (§7)

### 2.2 하지 않는다

| 항목 | 이유 |
|---|---|
| 드릴 루틴 이관 | 정본 §7.1: 워커가 드릴 루틴을 계속 돌린다. 기록 계층부터 뺀다 |
| SSE, 프롬프트, 판정 꼬리 제거 이관 | 워커에 남는다. §4 참조 |
| 그래프 임베딩 저장소 | 개념 단위 막힘과 약점 점수는 관계 테이블로 충분하다. "비슷한 개념 찾기"가 필요해질 때 판단한다 |
| 멀티유저, 인증 격리 | 하위 프로젝트 3 |
| HR 뷰 | 하위 프로젝트 4. 다만 저장 경계는 지금 나눈다 |
| GoCD, CI/CD 파이프라인 | §10 미결. 배포 방식을 이 설계에서 닫지 않는다 |

## 3. 경계

```
Worker (blog.chan99k.dev)                  Kotlin backend (api.<플랫폼 도메인>)
─────────────────────────────              ────────────────────────────────────
  드릴 루틴 전부                              약점 우선 선택  (DrillSelector 구현)
  SSE, 프롬프트, 판정 꼬리 제거                기록 영속      (콜드)
  KV = 기록의 핫 정본                          개념 추출
  CyclicDrillSelector = 폴백                   약점 점수
        │                                            │
        ├──── 비동기 영속 (단방향, 실패해도 드릴 진행) ──▶│
        └◀─── pick() 하루 1회, 실패 시 폴백 ────────────┘
```

### 3.1 포트가 이미 잘려 있다

`workers/interview/src/application/ports.ts` 가 이 이관을 예상하고 쓰여 있다.

```ts
export interface DrillSelector {
  pick(published: string[], cursor: DrillCursor): Promise<string | null>;
}
// 주석 원문: "지금은 순환뿐이지만 하위 프로젝트 2에서 약점 우선 선택으로
//            바뀌는 자리라 포트로 둔다"
```

따라서 이관은 새 경계를 뚫는 일이 아니라 **포트 뒤 어댑터를 바꾸는 일**이다. 워커의
유스케이스(`OpenDrill`, `AnswerDrillTurn`, `RecordStuck`, `EnterDrill`)와 도메인
(`domain/drill/**`)은 한 줄도 바뀌지 않는다.

### 3.2 KV 가 기록의 핫 정본으로 남는다

`DrillStore` 구현을 HTTP 어댑터로 갈아끼우지 않는다. `KvDrillStore` 를 그대로 두고,
그 옆에 backend 로 흘려보내는 경로를 단방향으로 붙인다.

```
saveStuck(record)
  ├─ KV 에 쓴다            동기. 이것이 성공이면 드릴은 성공
  └─ backend 로 보낸다     비동기. 실패해도 드릴 흐름을 막지 않는다
```

**근거는 착수 게이트다.** 지금은 드릴 연속 30일을 쌓는 중이고(정본 §8), 그 기간에
가장 피해야 할 실패가 "backend 장애로 오늘 드릴을 못 돈 것"이다. backend 를 기록의
정본으로 만들면 backend 가용성이 곧 드릴 가용성이 된다. 단방향 비동기로 두면
backend 가 죽어도 드릴은 돈다.

### 3.3 선택은 폴백을 갖는다

`pick()` 은 하루 한 번 cron 시점에만 불린다. backend 가 응답하지 않으면 기존
`CyclicDrillSelector` 로 떨어뜨린다. 우아한 성능 저하가 포트 구조에서 그대로 나온다.

```
OpenDrill
  └─ selector.pick()
       ├─ WeaknessFirstSelector (HTTP -> backend)   정상
       └─ CyclicDrillSelector                        backend 무응답 시
```

폴백이 돌았다는 사실은 기록한다. 조용히 순환으로 돌면 약점 선택이 몇 주째 죽어 있어도
눈치채지 못한다.

## 4. 2026-09-06 설계에서 재판단한 결과

superseded 배너가 넘긴 4건이다. §3의 경계가 정해지면서 셋은 자동으로 정리됐다.

| 항목 | 2026-09-06 판단 | 2026-09-29 재판단 |
|---|---|---|
| SSE 에러 계약 | `event: error` 를 프로토콜에 명시 | **이관 대상 아님.** SSE 는 워커에 남는다. 2026-09-28 커밋 `4607dd0` 이 종료 프레임 없이 끊기는 경우의 EOF onError 를 워커에서 이미 처리했다 |
| 멱등키 | 모델 재과금 차단 | **유지하되 동기가 바뀐다.** 여기서는 비동기 영속의 재시도가 같은 막힘을 두 번 저장하는 것을 막는다. 키는 `(keyId, date, turn)`. 돈이 아니라 데이터 정합이 걸려 있다 |
| 가용성 예산 | 면접 API 99.5% | **backend 목표를 낮춘다.** §3.2 로 핫 경로가 없어졌다. 드릴 가용성은 워커와 KV 가 책임진다. backend 는 "하루 안에 복구되면 된다" 수준으로 충분하다 |
| WebFlux 기각 | 부하가 정당화하지 않음 | **유지.** 정본 §7.1 이 "가상 스레드 또는 코루틴"으로 이미 좁혔고 OQ-4 가 가상 스레드로 닫혔다(§6) |

세 번째가 이 설계에서 가장 크다. 9월 6일에는 가용성 예산을 지키려고 설계를 짰는데,
지금은 **경계를 바꿔 가용성 요구 자체를 없앴다.** 같은 문제를 더 싸게 푼 것이다.

## 5. 데이터

### 5.1 저장 경계 (FR-8, 원칙 3)

```
코치 경계 (작성자만)            공개 경계 (독자, HR)
  드릴 세션, 답변                 글
  막힘 (사용자 표시, AI 판정)     개념, 관계 (승인된 것만)
  약점 점수 (개념 단위)           서명, 타임스탬프
                                  AI 의심 표시, 자진 표시
```

정본 §7.3 이 "원칙 3은 접근 제어가 아니라 데이터 경계로 보장한다. HR 뷰 API 가 코치
저장소를 아예 참조하지 못하는 구조"라고 못 박았다. 이를 **스키마 분리 + 자격증명 분리**로
구현한다.

```
MySQL 인스턴스 1대
  ├─ coach_db    드릴, 막힘, 약점 점수
  │                coach 전용 계정만 접근. HR 뷰 코드는 이 계정을 갖지 않는다
  └─ public_db   글, 개념, 관계, 서명
                   public 계정. 코치 테이블에 대한 권한이 없다
```

인스턴스를 나누지 않는 이유는 비용이고, 계정을 나누는 이유는 원칙 3이다. **코드 리뷰가
아니라 DB 권한이 경계를 지킨다.** 하위 프로젝트 4에서 인스턴스 분리가 필요해지면
스키마가 이미 갈려 있어 옮기기 쉽다.

### 5.2 개념 수준 모델

```
coach_db
  drill_record      keyId, date, turn, postSlug, 질문, 답변
  stuck_record      keyId, date, turn, conceptId, 표시주체(user|ai), 근거
                    UNIQUE (keyId, date, turn)          <- 멱등키 (§4)
  weakness_score    keyId, conceptId, 점수, 최근막힘일시, 막힘횟수

public_db
  post              slug, 제목, 발행일
  concept           id, 이름, 설명
  post_concept      postSlug, conceptId, 승인여부
```

`stuck_record.conceptId` 가 US-4 의 핵심이다. 지금 워커의 `StuckRecord` 는 글 단위이고,
개념 단위로 올리는 것이 이 하위 프로젝트가 하는 일이다. 정본 §8 이 "개념(1단계는 글)
단위"라고 적어 이 승격을 예고해 뒀다.

### 5.3 개념 추출

글에서 개념을 뽑는 것은 AI 가 하고, **승인은 사람이 한다** (정본 원칙 1, FR). 승인 전
개념은 `post_concept.승인여부 = false` 로 남아 선택에 쓰이지 않는다. 승인 UI 는 하위
프로젝트 3 이지만, 승인되지 않은 개념이 약점 점수에 섞이지 않는 것은 지금 보장한다.

## 6. 런타임

정본 §7.1 이 확정해 둔 것을 그대로 승계한다.

```
언어        Kotlin (Java 아님)
프레임워크   Spring Boot 4
JDK         25
비동기 축    가상 스레드 단일축        <- OQ-4, 2026-09-29 결정
저장소      MySQL + Redis
위치        이 레포 안 backend/
호스트네임   api.<플랫폼 도메인>, Bearer 토큰
```

### 6.1 OQ-4 가상 스레드로 닫은 근거

기록 계층이 하는 일은 단건 쓰기와 단건 읽기-쓰기가 대부분이다. 병렬 조합이 필요한 곳은
개념 추출뿐인데, 그것은 배치성이고 하루 한 번이다. 코루틴의 structured concurrency 가
값을 하는 구간이 좁다.

```
선택   spring.threads.virtual.enabled=true, Spring MVC, 블로킹 JPA 그대로
기각   코루틴 단일축. suspend 규율과 JPA 경계 설계 비용이 얻는 것보다 크다
재검토 조건   개념 추출이 글 N 개를 동시에 AI 로 돌리는 형태가 되고,
              그 묶음의 취소와 타임아웃을 표현해야 할 때
```

JDK 25 라 `synchronized` pinning (JEP 491) 문제가 없다. 정본 §7.1 이 이미 짚었다.

## 7. rulebook 변경안

`.claude/rulebook.yaml` 의 레이어는 현재 전부 TypeScript 다. `backend/` 가 생기면
affx 가 디스패치할 레이어가 없어 `dispatch_fallback: ask_human` 에 걸린다.

**이 변경은 지금 적용하지 않는다.** `backend/` 가 아직 없는 상태에서 gradle 게이트를
넣으면 게이트가 실패해 현재 진행 중인 드릴 v2 작업까지 막는다. 아래 안을 문서로 두고,
구현 착수 시점에 `backend/` 스캐폴딩과 같은 커밋으로 넣는다.

```yaml
# layers 에 추가
  - id: backend-domain
    paths: ["backend/src/main/kotlin/**/domain/**"]
    canon: .claude/rules/backend-kotlin.md
    order: 6
    generate: false        # 약점 점수 규칙. 사람 전용
  - id: backend-application
    paths: ["backend/src/main/kotlin/**/application/**"]
    canon: .claude/rules/backend-kotlin.md
    order: 7
    generate: true
  - id: backend-infrastructure
    paths: ["backend/src/main/kotlin/**/infrastructure/**"]
    canon: .claude/rules/backend-kotlin.md
    order: 8
    generate: false        # DB 자격증명 경계(§5.1). 사람 전용
  - id: backend-interfaces
    paths: ["backend/src/main/kotlin/**/interfaces/**"]
    canon: .claude/rules/backend-kotlin.md
    order: 9               # content(order 9)와 충돌하면 content 를 10 으로 민다
    generate: true

# tests 에 추가
tests: [..., "backend/src/test/kotlin/**"]

# gates 에 추가
  - id: backend-test
    run: "cd backend && ./gradlew test"
    green:
      kind: exit
```

`backend-infrastructure` 를 사람 전용으로 두는 이유는 워커의 같은 레이어와 같다.
§5.1 의 계정 분리가 여기서 깨지면 원칙 3 이 무너진다.

`.claude/rules/backend-kotlin.md` (canon) 도 같이 써야 한다. 워커의 `backend.md` 가
헥사고날 경계를 어떻게 적었는지 보고 같은 형식으로 맞춘다.

## 8. ADR 작업

| 번호 | 종류 | 내용 |
|---|---|---|
| ADR-044 | 신규 | 플랫폼 백엔드 별도 오리진. ADR-034 부분 개정. 근거는 정본 §7.1 (테넌트마다 주소가 생기면 CORS 는 피할 수 없고, 백엔드가 아직 어떤 클라이언트도 의존하지 않는 지금이 되돌리기 비용이 가장 낮다) |
| ADR-003 | 개정 | 인프라 구성. MySQL + Redis 추가 |
| ADR-027 | 개정 | DB 호스팅. PostgreSQL 전제를 MySQL 로. 기존 e2-micro PostgreSQL 은 면접 워커 몫으로 범위를 좁힌다 |
| ADR-013 | 개정 | Kotlin/Spring 백엔드 추가 여부. "추가한다"로 닫고 근거를 이 설계로 연결 |

ADR-034 는 되돌리지 않는다. 적용 범위를 "블로그 테넌트 + 워커 API"로 좁힌다(정본 §7.1).

## 9. 착수 게이트

정본 §11 은 "각 단계의 게이트는 앞 단계의 성공 기준이다"라고 적었고, §8 의 하위
프로젝트 1 성공 기준은 **드릴 연속 30일**이다. 2026-09-29 기준 드릴 루틴 S6 구현이
2026-09-28 에 끝났으므로 연속 일수는 아직 한 자릿수다.

```
지금 한다     이 설계 문서, ADR 작성, rulebook 변경안
게이트 뒤     backend/ 스캐폴딩부터의 구현 착수
```

게이트의 취지는 "습관이 안 생겼는데 다음으로 넘어가지 마라"이고, 설계 문서를 쓰는 일은
드릴을 도는 일을 방해하지 않는다. 30일을 채우는 동안 설계가 익는다.

**이 절을 지우고 구현에 들어가려면 게이트를 넘기는 근거를 여기 적을 것.**

## 10. 미결

| # | 질문 | 왜 미뤘나 |
|---|------|----------|
| OQ-2 | JVM 호스트: Cloud Run(도쿄) vs Oracle free ARM | §3.2 로 backend 에 핫 경로가 없어졌다. 리전과 지연 제약이 사라졌고, 도쿄 고정의 이유였던 모델 호출 egress 는 워커에 남는다. 지금 확정할 실익이 줄었다. 정본 §12 가 이 설계를 기한으로 잡았으나 위 근거로 구현 착수 시점까지 연기한다 |
| 신규 | 배포 방식 (GoCD / GitHub Actions / 수동) | 저장소에 현재 CI 가 없고 배포는 손으로 치는 `wrangler deploy` 다(git.md). backend 가 생기면 정해야 하지만 호스트에 종속이라 같이 미룬다 |
| 신규 | MySQL, Redis 배치 | 호스트에 종속 |
| 신규 | 그래프 임베딩 저장소 | §2.2. 관계 테이블로 충분한 동안은 만들지 않는다 |
| OQ-6 | Claude 출력 워터마크 판별 API | 하위 프로젝트 3 (AI 의심 표시) 몫 |

## 11. 관련

- `docs/superpowers/specs/2026-09-17-interview-coach-platform-problem-definition.md` (정본)
- `docs/superpowers/specs/2026-09-06-kotlin-backend-gocd-design.md` (superseded. §4 가 재판단 결과)
- `docs/superpowers/specs/2026-09-19-drill-routine-design.md`, `2026-09-23-drill-routine-spec.md`
- `workers/interview/src/application/ports.ts` (`DrillStore`, `DrillSelector` 계약)
- `ADR.md` ADR-003, ADR-013, ADR-023, ADR-027, ADR-034
- `.claude/rulebook.yaml`, `.claude/rules/backend.md`
