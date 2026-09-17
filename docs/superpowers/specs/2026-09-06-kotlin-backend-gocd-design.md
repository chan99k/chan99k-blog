# AI 면접 백엔드 Kotlin 이관과 GoCD 파이프라인 도입 — 설계

> **Superseded (2026-09-17).** `2026-09-17-interview-coach-platform-problem-definition.md`가
> 이 문서를 대체한다. 전제가 바뀌었다: 면접 API 전체를 JVM으로 옮기지 않고 워커가 드릴
> 루틴을 계속 돌리며, 기록 계층부터 Kotlin으로 뺀다. 저장소는 PostgreSQL이 아니라
> MySQL + Redis다. 여기 적힌 개별 결정(SSE 에러 계약, 멱등키, 가용성 예산, WebFlux 기각)은
> 하위 프로젝트 2 설계에서 다시 판단해 가져온다. 이 문서는 기록으로 남긴다.

> 작성 2026-09-06. ADR-034(단일 오리진)의 후속이며 INFRA.md Phase 2 청사진을 대체한다.
> 이 문서는 설계이고, 실행 계획은 별도 plan 문서가 받는다.

---

## 1. 배경과 목적

### 1.1 두 개의 목적

이 작업에는 목적이 둘 있고, 둘이 같지 않다.

```
제품 목적    AI 모의면접의 런타임을 엣지(Worker)에서 오리진(JVM)으로 옮긴다
경력 목적    토스인슈어런스 Server Developer 지원에 쓸 실증 가능한 증거를 만든다
```

두 번째가 이 설계의 여러 판단을 지배한다. 순수하게 제품만 보면 지금 Worker 구성으로
충분하고, 굳이 JVM 오리진을 둘 이유가 없다. **이 문서는 그 사실을 숨기지 않는다.**
다만 경력 목적이 설계를 오염시키지 않도록, 아래 원칙을 둔다.

> **원칙 — 이력서에 적고 싶다는 것은 기술 선택의 근거가 될 수 없다.**
> 어떤 기술을 쓰는 이유가 "공고에 있어서"뿐이라면 쓰지 않는다.
> 이 원칙 때문에 실제로 기각된 것이 §4.1의 Spring WebFlux다.

### 1.2 현재 상태 (2026-09-06)

```
blog.chan99k.dev ──▶ Cloudflare Worker ──┬── 정적 자산 (SSG out/, ADR-031)
                                          ├── /api/interview/*   KV 상태, DO egress 도쿄 고정
                                          └── /api/posts/*/views KV

workers/interview   src 1,635줄 / test 1,588줄, 테스트 파일 19개
                    2026-08-17 배포, 운영 중
```

테스트 19개가 auth, token, access-verifier, invite, rate-limit, usage-policy, budget,
sse, claude, question, prompt, corpus, kv, admin, egress, smoke를 덮고 있다.
**이관에서 이 테스트들은 부담이 아니라 자산이다 — 행동 계약이 이미 문서화돼 있다.**

---

## 2. 범위

### 2.1 한다

- `/api/interview/*`를 Kotlin/Spring 오리진으로 이관
- GoCD 파이프라인 도입 (Pipeline as Code)
- 가용성을 설계 대상으로 다룸 (예산 명시, 성능 저하 설계, 장애 훈련 실측)

### 2.2 하지 않는다

| 항목 | 이유 |
|---|---|
| 조회수 이관 | 엣지에서 세는 것이 자연스럽고 옮겨서 얻는 것이 없다 |
| Spring WebFlux | §4.1. 부하가 정당화하지 않는다 |
| Kafka | 이 시스템에 메시지 브로커를 둘 이유가 없다 |
| Helm Template | 파이프라인 3개 규모에 추상화 이득이 없다 |
| Kustomize / k3s | 쿠버네티스를 두지 않으므로 적용 대상이 없다 |
| Cloud SQL HA, 다중 리전 | §7.2. 비용이 정당화되지 않는다 |
| 자체 구축 Prometheus/Grafana | §8.5. 관측을 선점 가능한 호스트에 두면 안 된다 |

---

## 3. 목표 아키텍처

```
                         blog.chan99k.dev  (단일 호스트네임 유지, ADR-034 보존)
                                  │
                    ┌─────────────┴─────────────┐
                    │   Cloudflare Worker       │
                    │                           │
                    │  정적 자산 (SSG out/)      │
                    │  /api/posts/*/views  (KV)  │
                    │  /api/interview/*    ──────┼──── 프록시 + KV 접근 대행
                    └─────────────┬─────────────┘
                                  │
                                  ▼
              GCP asia-northeast1 (도쿄)
              ┌────────────────────────────────────┐
              │  Cloud Run   Kotlin / Spring MVC   │
              │              scale-to-zero          │
              └────────────────┬───────────────────┘
                               │  (콜드 경로만)
                               ▼
              GCP us-* (Always Free, 기존)
              ┌────────────────────────────────────┐
              │  e2-micro   PostgreSQL 16 + pgvector│
              └────────────────────────────────────┘

              GCP asia-northeast1
              ┌────────────────────────────────────┐
              │  e2-medium spot VM   월 ~$7         │
              │    GoCD Server + Agent (Compose)    │
              │    영속 디스크 분리                  │
              │    attached SA ──▶ gcloud run deploy │
              └────────────────────────────────────┘
```

### 3.1 핵심 결정

**D1. ADR-034를 되돌리지 않는다.** 호스트네임은 `blog.chan99k.dev` 하나로 유지하고,
Worker가 앞단 프록시로 남는다. 바뀌는 것은 `/api/interview/*`의 **오리진**뿐이다.
인증이 httpOnly Cookie 기반(ADR-023)이라 호스트가 갈리면 쿠키 설계를 통째로 다시
해야 하는데, 단일 오리진을 유지하면 그 문제가 발생하지 않는다.

**D2. Durable Object의 egress 도쿄 고정을 Cloud Run 리전 선택으로 대체한다.**
2026-09-01 커밋이 DO로 달성한 "모델 호출 egress를 도쿄에 고정"이라는 의도를,
Cloud Run을 `asia-northeast1`에 두는 것만으로 달성한다. DO를 제거할 수 있어
구성이 오히려 단순해진다.

**D3. 조회수는 Worker/KV에 그대로 둔다.** 이관 범위를 좁혀 예산을 지킨다.

---

## 4. 백엔드 내부 구조

### 4.1 Spring WebFlux를 쓰지 않는다 (기각 기록)

SSE 스트리밍이 있으므로 WebFlux를 검토했고, **기각했다.**

```
WebFlux 가 이기는 조건    I/O 대기가 길고 동시 연결이 많아 스레드를 아껴야 할 때
이 서비스의 실제 부하      체험 키로 게이팅된 개인 블로그. 동시 세션 한 자릿수
```

부하가 정당화하지 않는다. Spring MVC도 `SseEmitter`로 SSE를 제공하고, Java 21
virtual threads(`spring.threads.virtual.enabled=true`)를 켜면 롱리빙 연결이
스레드를 점유하는 고전적 문제도 사라진다. WebFlux를 택하면 JPA(블로킹)를 포기하고
R2DBC로 가야 하는데, 그러면 QueryDSL도 잃는다.

**재검토 조건**: 동시 스트리밍 연결이 수백 단위로 올라가면 WebFlux + R2DBC를 다시
검토한다. 그 전까지는 이 기각을 유지한다.

### 4.2 모듈 구조

```
app     domain + application.  내부는 Spring Modulith 4모듈
          auth        초대키, 토큰, 접근 검증
          usage       레이트 리밋, 예산, 사용량 정책
          interview   세션, 프롬프트, 질문, 스트리밍 오케스트레이션
          corpus      블로그 글 주입 (ADR-026)
infra   adapter.  PostgreSQL, Claude HTTP, corpus 로더
boot    조립 + Modulith 검증 테스트
```

의존 방향은 `interview → usage → auth`이며 `corpus`는 `interview`만 참조한다.

**주의**: Modulith의 모듈 검증은 `@SpringBootApplication` 기준 패키지 스캔이므로
`boot`에서 `ApplicationModules.verify()`를 실행하고, 그 검증 범위는 `app` 내부로
한정된다. `infra`의 어댑터는 Modulith 모듈 경계 밖에 있다. 코어 경계만 검증하는
것으로 충분하다고 판단했다. giftify의 `bc:*` 구성과 대조해 확인할 것.

### 4.3 포팅 전략 — characterization test

기존 Worker를 지우지 않고 살려둔 채, 같은 요청에 같은 응답을 내는지 대조한다.

```
1  Kotlin 구현이 기존 TS 테스트 19개의 계약을 통과
2  동일 입력을 Worker 와 Kotlin 양쪽에 보내 응답 대조 (하네스)
3  대조가 안정적으로 통과하면 Worker 프록시의 목적지를 전환
4  전환 후에도 기존 Worker 코드는 한동안 남긴다 (롤백 경로)
```

레이트 리밋 경계값, 예산 계산, 토큰 만료 같은 정책 로직은 눈으로 옮기면 반드시
틀리는 종류다. 대조가 있어야 안전하다.

---

## 5. 데이터와 상태

### 5.1 상태 배치

```
상태                      위치                        핫 경로   근거
──────────────────────────────────────────────────────────────────────────
세션 대화 상태             KV (정본) + PG (비동기 영속)   O      DB 장애에도 진행
사용량, 레이트 카운터       KV (원자적 증가)              O      가용성 > 정확도
초대키/토큰 검증           KV                           O      조회는 잦고 발급은 드묾
초대키 원본, 발급 이력      PG                           X      감사용
세션 기록, 전사            PG                           X      복기/분석용
```

**D4. PostgreSQL을 전부 콜드 경로로 내린다.** 이 배치의 부수 효과가 크다.
기존 PostgreSQL은 GCP Always Free 제약(us-west1/us-central1/us-east1 한정,
INFRA.md §2.4) 때문에 **미국에 있고**, Cloud Run은 도쿄에 둔다. 핫 경로에 DB가
있으면 요청마다 태평양을 건너 100~150ms가 붙는다. DB를 콜드 경로로 내리면 그
지연이 사용자 경험에 닿지 않는다.

무료 관리형 대안을 검토했으나 둘 다 기각했다.

```
Neon        도쿄 리전 없음 (APAC 은 싱가포르, 시드니뿐)
Supabase    도쿄 있고 pgvector 도 있으나, 7일 유휴 시 프로젝트 일시정지
            -> 가용성을 설계 주제로 삼는 프로젝트와 정면 충돌
```

### 5.2 KV와 PG의 정합성 — 유실을 허용하고 범위를 명시한다

**D5. KV -> PG 반영 실패 시 유실을 허용한다.** 대신 허용 범위를 못 박는다.

```
유실 허용     세션 전사, 대화 기록      용도가 분석/복기이므로 일부 유실이 치명적이지 않다
유실 불가     사용량, 예산 카운터        KV 가 정본이므로 PG 반영 실패가 곧 손해가 아니다
유실 불가     초대키 원본, 감사 로그     발급 경로에서 PG 쓰기를 동기로 확인한다
```

Outbox 패턴(giftify의 Event Publication Registry)을 쓰면 유실을 없앨 수 있으나,
그 패턴은 giftify에 이미 있어 새 증거로서의 가치가 낮고 예산이 빠듯하다.
**3주차에 여유가 생기면 승격한다.**

### 5.3 스키마 초안

```sql
-- V1__baseline.sql
invite_key          키 원본, 발급자, 발급일시, 만료, tier, 폐기여부
interview_session   id, invite_key_id, 시작/종료 시각, 상태, post_slugs
interview_message   session_id, role, content, token_in, token_out, created_at
usage_ledger        invite_key_id, 일자, 요청수, 토큰 합계   -- KV 카운터의 콜드 사본
audit_log           actor, action, target, created_at
```

Flyway로 관리하고 마이그레이션을 GoCD 파이프라인 단계에 넣는다. 배포와 스키마
변경의 순서 문제를 실제로 다루게 되며, 확장-축소(expand-contract) 패턴을 기본으로
한다 — 롤백 불가능한 파괴적 마이그레이션은 파이프라인에서 거부한다.

### 5.4 KV 접근 경로

**D6. Cloud Run은 Cloudflare KV에 직접 접근하지 않는다. Worker가 대행한다.**

Worker가 이미 앞단 프록시로 남으므로, 세션과 카운터 접근을 Worker가 맡고 Kotlin은
순수 로직과 모델 호출을 맡는다. **Kotlin 쪽은 상태를 갖지 않는다.**
대가로 Worker와 Kotlin 사이에 계약이 하나 늘어난다.

---

## 6. 배포 파이프라인

### 6.1 GoCD 배치

```
GCP asia-northeast1
  e2-medium spot VM
    GoCD Server + Agent (Docker Compose)
    GoCD 데이터는 영속 디스크에 분리
    VM attached service account -> gcloud run deploy   (키 파일 없음)
```

**D7. GoCD는 spot, 앱은 Cloud Run.** spot은 24시간 내 언제든 선점되므로 앱을
올리면 안 된다. 반면 **CI가 멈추는 것은 참을 수 있다** — 배포만 지연되고 서비스는
살아 있다. 이 비대칭이 배치를 결정한다.

선점 대응이 별도 과제로 생긴다. GoCD 데이터를 영속 디스크에 두고, 자동 재기동을
구성하며, 파이프라인 이력이 보존되는지 실제로 시뮬레이션해 확인한다.

**대안 기록**: Oracle Cloud Always Free(ARM Ampere A1, 4 OCPU / 24GB)는 월 $0에
GoCD와 앱을 모두 수용할 수 있고, GoCD도 v24.1.0부터 arm64 공식 이미지를 낸다.
그러나 ARM 인스턴스 재고 확보에 실패했다. **인스턴스 생성 재시도를 크론으로
걸어두고, 확보되면 GoCD를 이전해 월 $7을 없앤다.**

### 6.2 파이프라인 범위

toss.tech의 4단계 진화 중 규모에 맞는 지점을 고른다.

```
1  Pipeline as Code   YAML + Git + gocd-yaml-config-plugin        채택
2  Template           공통 설정 추상화                             채택
3  Helm Template      조건문/반복문으로 프로그래머블하게            기각 — 파이프라인 3개
4  CI 검증            재렌더링 diff 를 테스트로                     채택 (다른 도구로)
```

**D8. 4단계의 검증 논리를 Helm이 아니라 Terraform으로 가져온다.**
`terraform plan`이 비어 있는지 CI에서 확인하면, "의도한 변경만 반영됐는지"를
재렌더링 diff와 동일한 논리로 검증한다. 블로그에 이미 `infra/terraform/` 11개
파일이 있어 대상도 있다.

파이프라인 목록:

```
build-and-test       Kotlin 빌드 + 테스트
deploy-cloud-run     이미지 빌드 + Cloud Run 배포 + Flyway 마이그레이션
infra-verify         terraform plan 이 비어 있는지 확인
```

---

## 7. 가용성

공고가 "필요"로 요구하는 유일한 항목이 고가용성이며, 이 절이 그에 대한 답이다.

### 7.1 가용성 지도

```
계층                     상태            비고
──────────────────────────────────────────────────────────────
Cloudflare Worker/CDN    사실상 HA       글로벌 애니캐스트
Cloud Run                리전 내 다중 존  SLA 99.95%. 단일 리전이라 리전 장애엔 취약
PostgreSQL (e2-micro)    SPOF            단일 존/인스턴스, 무료 티어라 SLA 없음
GoCD (spot VM)           SPOF (허용)      멈춰도 서비스는 죽지 않는다
```

합성 가용성은 가장 약한 고리를 넘지 못한다. 약한 고리는 PostgreSQL 하나다.

### 7.2 진짜 HA는 사지 않는다

```
Cloud SQL 리전 HA           월 $50 이상
e2-micro 2대 스트리밍 복제   Always Free 는 계정당 1대. 2대째는 유료
Cloud Run 다중 리전 + LB     LB 만 월 $18 부터
```

개인 프로젝트 예산으로 살 수 없고, 동시 세션 한 자릿수인 서비스에 정당화되지도
않는다. **"HA 구성을 흉내내는" 대신 "가용성을 설계 대상으로 다룬다."**

### 7.3 가용성 예산

```
AI 면접        99.5%    월 허용 다운타임 3.6시간    DB 의존. 가장 약한 경로
조회수         99.9%                              KV 기반. DB 장애와 무관
블로그 본문    99.99%                             순수 SSG
```

계층마다 목표를 다르게 두는 것 자체가 판단이다. 전부 99.99%로 적으면 아무것도
결정하지 않은 것이다.

### 7.4 우아한 성능 저하

```
PostgreSQL down
  ├─ 블로그 본문        영향 없음 (SSG)
  ├─ 조회수             영향 없음 (KV)
  ├─ 진행 중 면접 세션   계속 진행       ← §5.1 에서 KV 를 정본으로 둔 이유
  └─ 신규 세션 생성      503 + Retry-After (500 이 아니다)
```

세션 상태를 DB에만 두면 DB가 죽는 순간 진행 중 대화가 전부 끊긴다. KV를 정본으로
두는 배치가 이 문제를 없앤다. **비용이 들지 않으면서 가용성 설계의 가장 구체적인
증거가 되는 부분이다.**

### 7.5 장애 훈련 (실측)

```
훈련 1  PostgreSQL 컨테이너 kill      성능 저하가 §7.4 설계대로 도는가
훈련 2  Cloud Run 리비전 롤백          배포 실패 시 되돌리는 실제 소요 시간
훈련 3  spot VM 선점 시뮬레이션        GoCD 자동 복구, 파이프라인 이력 보존
훈련 4  pg_dump -> R2 -> 복원          RTO/RPO 실측
```

INFRA.md §5는 RTO 30분, RPO 24시간을 **추정으로만** 적고 있다. 훈련 4로 실측치를
얻어 그 문서를 갱신한다.

---

## 8. 에러 처리와 관측

### 8.1 실패 모드

```
F1  Claude API 실패          타임아웃 / 429 / 5xx / 컨텍스트 초과
F2  스트리밍 중간 실패        이미 200 을 보낸 뒤 끊김
F3  Cloud Run 콜드스타트      scale-to-zero 라 첫 요청이 느림
F4  Worker -> Cloud Run 실패  오리진 다운 / 네트워크
F5  PostgreSQL 다운           콜드 경로라 서비스는 살아야 한다 (§7.4)
F6  KV 실패                   핫 경로. 세션이 죽는다
F7  예산 초과                 월 한도를 넘는 모델 호출
```

### 8.2 SSE 에러 계약 (F2)

**D9. `event: error`를 프로토콜의 일부로 정의한다.**

```
정상    200 OK
        event: token   data: {"text":"..."}
        event: done    data: {"usage":{...}}

실패    200 OK
        event: token   data: {"text":"..."}
        event: error   data: {"code":"UPSTREAM_TIMEOUT","retryable":true}
```

응답 헤더를 이미 보낸 뒤이므로 HTTP 상태 코드로는 에러를 알릴 수 없다.
클라이언트의 부분 응답 처리(버림 / 남김 + 재시도)를 계약에 포함한다.

**부분 응답도 토큰을 소비한다.** 실패했다고 사용량을 세지 않으면 예산 통제가
뚫린다. 끊긴 시점까지의 토큰을 계상한다.

### 8.3 멱등키 (재과금 차단)

**D10. 메시지 전송 요청에 클라이언트 생성 멱등키를 요구한다.**

모델 호출은 비멱등이고 돈이 든다. 새로고침이나 자동 재시도로 같은 질문에 두 번
과금되면 안 된다.

```
KV 에 (세션id, 멱등키) 로 상태 기록
  진행 중 재요청  -> 기존 스트림에 붙이거나 409
  완료 후 재요청  -> 저장된 응답 반환. 재과금 없음
```

giftify의 3계층 멱등성(Redis AOP -> DB 가드 -> `@EventIdempotent`)을 축소해
재사용한다. giftify는 결제, 여기는 모델 과금이라 동기가 같다.

### 8.4 타임아웃 계층

안쪽이 바깥쪽보다 짧아야 한다. 반대면 바깥이 먼저 끊겨 안쪽 작업이 고아가 된다.

```
Claude API 호출        60s     가장 짧게
Cloud Run 요청         120s
Cloudflare Worker      제한 실측 필요   ★ 미결
브라우저 SSE           무한 (하트비트로 생존 확인)
```

★ Worker의 스트리밍 프록시 제한이 Cloud Run보다 짧으면, 긴 답변에서 오리진은
계속 생성 중인데 클라이언트가 먼저 끊긴다. 실측한 뒤 필요하면 `max_tokens`로
응답 길이를 제한해 안쪽이 먼저 끝나게 만든다.

### 8.5 관측

**D11. 관측 스택을 spot VM에 두지 않는다.** 선점당하는 호스트에 관측을 올리면
장애 때 가장 먼저 눈이 먼다.

```
메트릭, 로그      Cloud Logging + Cloud Monitoring   무료 티어 내 $0
SLO 대시보드      Grafana Cloud 무료 티어
자체 구축         하지 않음 — giftify 에 이미 있고, spot 위에 둘 수 없다
```

측정 대상은 §7.3의 가용성 목표를 실제로 재는 것을 우선한다.

```
/api/interview/* 가용성          99.5% SLO, 에러 예산 소진율
모델 호출 지연 p50/p95/p99        F1, F3
스트리밍 완주율 (event:done 비율)  F2
토큰 사용량 일/월 누적            F7
KV, PG 에러율                    F5, F6
GoCD spot 선점 횟수              CI 가용성
```

알림은 에러 예산 50%/90% 소진, 일일 토큰 예산 80% 초과, 스트리밍 완주율 급락,
파이프라인 실패를 대상으로 한다.

---

## 9. 테스트 전략

```
계층              방법                                   비고
─────────────────────────────────────────────────────────────────────
정책 로직         기존 TS 테스트 19개를 Kotlin 으로 이식    JUnit5 + MockK
행동 동치         characterization 대조 하네스 (§4.3)     런타임 교체의 핵심 검증
영속              Testcontainers PostgreSQL + Flyway      ops-console 에서 H2 -> TC
                                                         전환으로 제약 누락 8건 적발 전례
SSE               MockMvc asyncDispatch                   정상/중간실패/타임아웃 3케이스
모델 호출         WireMock 녹화-재생                      CI 에서 Claude 를 부르지 않는다
경계 강제         Modulith verify() + ArchUnit            boot 모듈에서 실행
부하              k6 (기존 자산 재사용) + SSE 시나리오 신규
```

---

## 10. 일정과 예산

### 10.1 예산

```
초기 추정                                        83h
  Helm Template 제외                             -6h
  PostgreSQL 신규 구축 안 함 (기존 재사용)         -3h
  KV 접근을 Worker 가 대행 (D6)                   -3h
  관측 관리형 사용 (D11)                          -4h
  Outbox 안 함 (D5)                              -6h
  MVC + virtual threads (WebFlux 기각, §4.1)      -3h
  spot 선점 대응                                  +4h
  장애 훈련 4건 + RTO/RPO 실측                    +5h
  SLO 대시보드                                    +3h
  멱등키 설계/구현 (D10)                          +4h
  terraform plan 검증 CI (D8)                     +2h
                                                 ────
합계                                              76h
예산 (하루 3.5h × 20일)                           70h
초과                                              -6h
```

초과분을 흡수할 컷 순서를 미리 정한다.

```
1순위   terraform plan 검증 CI 제외        -2h
2순위   장애 훈련 4건 -> 2건 (훈련 1, 4만)  -2.5h
3순위   SLO 대시보드 -> 지표 수집만          -2h
```

2순위와 3순위는 공고의 "필요" 항목과 직결되므로 가급적 지킨다.

### 10.2 3주 일정

접근은 **얇게 세로로 먼저 관통(walking skeleton)** 이다.

```
Week 1 — 관통
  D1   spot VM 생성(도쿄) + 영속 디스크 + GoCD Server/Agent Compose
       병행: Oracle ARM 확보 크론
  D2   GoCD 파이프라인 YAML 1개 (gocd-yaml-config-plugin)
  D3   Kotlin 3모듈 골격 + 헬스체크 엔드포인트 1개
  D4   Cloud Run 배포 + attached SA 키리스 확인
  D5   GoCD -> Cloud Run 배포 파이프라인 완주      ★ 세로 관통 완료
  D6   Worker 프록시 라우트 + characterization 하네스
  D7   버퍼 / spot 선점 시뮬레이션

Week 2 — 이관
  D8-9    auth, token, invite 포팅 + 테스트 이식
  D10-11  usage, rate-limit, budget 포팅 + 멱등키 구현
  D12-13  interview, prompt, corpus 포팅 + SSE 계약
  D14     Flyway + Testcontainers. 대조 전량 통과 -> 트래픽 전환

Week 3 — 굳히기
  D15  GoCD Template 도입
  D16  관측 지표 + SLO 대시보드
  D17  장애 훈련 4건, RTO/RPO 실측 -> INFRA.md 갱신
  D18  ADR 작성
  D19  이력서/포트폴리오 반영 + 기술 글 초안
  D20  버퍼
```

**D5가 분기점이다.** 여기까지 도달하면 어디서 잘려도 전 구간이 도는 상태가
확보된다. D5가 밀리면 그 시점에 Week 2의 이관 범위를 축소한다.

---

## 11. 결정 요약

| # | 결정 |
|---|---|
| D1 | ADR-034 유지. 단일 호스트네임, Worker 프록시, 오리진만 교체 |
| D2 | DO egress 도쿄 고정을 Cloud Run 리전(asia-northeast1)으로 대체 |
| D3 | 조회수는 Worker/KV 유지 |
| D4 | PostgreSQL을 전부 콜드 경로로. 기존 US e2-micro 재사용 |
| D5 | KV -> PG 유실 허용. 허용 범위를 명시. Outbox는 여유 시 승격 |
| D6 | KV 접근은 Worker 대행. Kotlin은 상태를 갖지 않음 |
| D7 | GoCD는 spot VM, 앱은 Cloud Run |
| D8 | 재렌더링 diff 검증을 Terraform으로 구현 |
| D9 | SSE 에러를 `event: error`로 프로토콜에 명시. 부분 토큰 계상 |
| D10 | 메시지 전송에 멱등키 요구 |
| D11 | 관측은 관리형. spot VM에 두지 않음 |
| — | Spring WebFlux 기각 (§4.1). 재검토 조건 명시 |

---

## 12. 미결

```
Cloudflare Worker 스트리밍 프록시 제한      §8.4. 실측 필요
Anthropic 공식 Java SDK 사용 가능 여부       없으면 HTTP + SSE 파싱 직접 구현.
                                            공수가 꽤 달라진다
velite 빌드 산출물을 JVM 이 읽는 경로        corpus 이식 (ADR-026 전체 글 주입)
Modulith 모듈 경계와 Gradle 모듈의 관계      giftify bc:* 구성과 대조
Oracle ARM 인스턴스 확보 여부                확보 시 GoCD 이전으로 월 $7 절감
```

---

## 13. 이 설계가 채우지 못하는 것

정직하게 남긴다.

```
대용량 트래픽 경험    개인 블로그에서 만들 수 없다. 끝까지 빈칸으로 남는다
                     k6 로 만든 부하는 "내가 만든 부하"이지 사용자 부하가 아니다
Spring WebFlux       의도적으로 기각했다. 기각을 설명하는 것으로 대신한다
Kafka                이 시스템에 둘 이유가 없다
```

---

## 14. 관련

- `ADR.md` ADR-023(인증), ADR-026(컨텍스트 주입), ADR-031(SSG), ADR-034(단일 오리진)
- `INFRA.md` §2 Phase 2 청사진, §5 재해 복구 (이 설계가 갱신 대상)
- `API_DESIGN.md` 엔드포인트 계약
- `workers/interview/test/` 19개 테스트 = 이관의 행동 계약
