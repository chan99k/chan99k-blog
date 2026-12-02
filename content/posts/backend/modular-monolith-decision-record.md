---
title: "Wallet은 Payment의 일부인가? 서브 도메인 경계를 둘러싼 아키텍처 논쟁과 결정"
summary: "Giftify 백엔드에서 Wallet(지갑) 기능을 구현하면서 \"서브 도메인별로 독립적인 Hexagonal 구조를 가져야 하는가?\"라는 질문에 직면했습니다. 외부 리뷰어는 \"Wallet은 Use Case level에서 Payment의 일부\"라고 주장했고, 우리는 \"사용자 facing UseCase가 있으므로 독립 모듈\"이라고 반박했습니다. 이 글은 Actor 기준 분석, Spring Modulith 모듈 인식, Conway's Law를 활용한 결정 과정과 그 근거를 기록합니다."
publishedAt: 2026-02-27
category: backend
tags: ["spring-modulith", "hexagonal-architecture", "modular-monolith", "subdomain", "architecture-decision", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-09-modular-monolith-decision-record.md"
---
## 요약

Giftify 백엔드에서 Wallet(지갑) 기능을 구현하면서 "서브 도메인별로 독립적인 Hexagonal 구조를 가져야 하는가?"라는 질문에 직면했습니다. 외부 리뷰어는 "Wallet은 Use Case level에서 Payment의 일부"라고 주장했고, 우리는 "사용자 facing UseCase가 있으므로 독립 모듈"이라고 반박했습니다. 이 글은 Actor 기준 분석, Spring Modulith 모듈 인식, Conway's Law를 활용한 결정 과정과 그 근거를 기록합니다.

## 배경: "지갑은 결제의 일부인가, 독립 도메인인가?"

### 시스템 구조

Giftify는 Spring Modulith 기반의 모듈러 모놀리스입니다. 하나의 JVM(api-server) 안에 여러 바운디드 컨텍스트가 Spring Modulith 모듈로 존재합니다.

```
bc/core/                  # Gradle 모듈
└── src/main/java/app/giftify/
    ├── payment/          # Spring Modulith 모듈
    ├── wallet/           # Spring Modulith 모듈 (논쟁의 대상!)
    ├── order/            # Spring Modulith 모듈
    └── funding/          # Spring Modulith 모듈
```

### Wallet 기능 요구사항

- 예치금 충전 (`POST /api/wallet/charge`)
- 잔액 조회 (`GET /api/wallet/balance`)
- 출금 (`POST /api/wallet/withdraw`)
- 결제 시 예치금 차감 (Payment에서 호출)
- 정산금 지급 (Settlement에서 호출)

### 논쟁의 발단

Wallet 구현 PR을 리뷰하던 외부 리뷰어가 다음과 같은 비판을 제기했습니다:

> "애그리것 단위로 Hexagonal을 복제하면 미니 서비스 구조가 된다.
> Wallet은 Domain level에서는 독립이지만, Use Case level에서는 Payment의 일부다."

이 말의 의미는 다음과 같습니다:

- Wallet 도메인 모델은 독립적이다 (O)
- 하지만 사용자가 호출하는 UseCase는 Payment를 통해서만 접근된다 (X?)
- 따라서 Wallet의 application/adapter는 Payment 모듈에 통합되어야 한다

**문제:** 우리는 Wallet에 사용자 facing UseCase가 있다고 판단했는데, 리뷰어는 없다고 판단한 것입니다.

## 발견 과정: Actor 기준으로 독립성 판단하기

### Q1: "사용자 facing UseCase"란 무엇인가?

이 질문을 명확히 하기 위해 Actor 기준 분석 테이블을 작성했습니다.

| UseCase | API | Actor | Payment 관련? |
|---------|-----|-------|---------------|
| 예치금 충전 | `POST /api/wallet/charge` | 일반 사용자 | 결제 수단 중 하나 |
| 잔액 조회 | `GET /api/wallet/balance` | 일반 사용자 | 무관 |
| 출금 | `POST /api/wallet/withdraw` | 판매자 | 무관 |
| 결제 시 차감 | `DeductWalletUseCase` | Payment 시스템 | Payment 내부 |
| 정산금 지급 | `SettlementPayoutUseCase` | Settlement 시스템 | Payment와 무관 |

**분석 결과:**
- 사용자가 직접 호출하는 API: 충전, 조회, 출금
- 시스템이 호출하는 내부 API: 차감, 정산금 지급

**결론:** Wallet에는 명백히 사용자 facing UseCase가 있다.

### Q2: Spring Modulith는 어떻게 모듈을 인식하는가?

Spring Modulith의 모듈 인식 규칙을 확인했습니다.

**기본 규칙:**
- `app.giftify` 직하위 패키지가 자동으로 모듈로 인식됨
- `domain/`, `application/`, `adapter/`는 자동으로 internal 처리 (외부 접근 불가)
- 공개하려면 `@org.springframework.modulith.NamedInterface` 사용

**우리의 구조:**
```
app.giftify.payment/      <- Spring Modulith 모듈 1
app.giftify.wallet/       <- Spring Modulith 모듈 2
app.giftify.order/        <- Spring Modulith 모듈 3
```

**리뷰어가 제안한 구조:**
```
app.giftify.payment/
├── application/          <- PaymentFacade가 모든 UseCase 조율
├── domain/
│   ├── payment/
│   └── wallet/
└── adapter/
```

**문제점:**
- PaymentFacade가 비대화 (충전, 출금, 조회, 결제, 환불, 정산 모두 포함)
- Wallet의 독립적인 UseCase를 표현하기 어려움
- 모듈 간 의존성 검증 불가 (Spring Modulith 활용 못함)

### Q3: 모듈 분리의 기준은 무엇인가?

아키텍처 결정 흐름도를 작성했습니다.

```
[서브 도메인 분석]
    ↓
[사용자 facing UseCase가 있는가?]
    ↓ 예
[독립 Spring Modulith 모듈]
    ↓
[자체 application/adapter 보유]
    ↓
[Actor 기준 검증]
    ↓ 통과
[독립 모듈 확정]
```

**Wallet 검증:**
1. 사용자 facing UseCase: O (충전, 조회, 출금)
2. 자체 application/adapter: O (독립적인 Hexagonal)
3. Actor: 일반 사용자, 판매자 (Payment와 무관)
4. 결론: 독립 모듈 타당

## 해결 과정: 외부 리뷰어를 설득하다

### 반박 논리 정리

| 리뷰어 주장 | 우리 반박 |
|------------|----------|
| "Wallet은 Use Case level에서 Payment의 일부" | "충전/출금/조회는 Payment와 무관한 사용자 facing UseCase" |
| "Hexagonal을 복제하면 미니 서비스 구조" | "사용자 facing UseCase가 있으면 독립 Hexagonal이 자연스러움" |
| "Facade에서 통합 관리" | "Facade 비대화, Spring Modulith 활용 불가" |

### Conway's Law 활용

Conway's Law를 근거로 제시했습니다:

> "시스템 구조는 결국 조직(팀) 구조와 일치하게 된다."

**우리의 팀 구조:**
- Payment 담당: PG 연동, 결제 흐름
- Wallet 담당: 예치금 관리, 지갑 정책
- Settlement 담당: 정산 로직

**결론:** 팀 구조가 이미 분리되어 있으므로, 코드 구조도 분리하는 것이 자연스럽다.

### 점진적 배포 전략 제시

모놀리스에서 MSA로의 전환 로드맵도 함께 제시했습니다.

**Phase 1 (현재): 모놀리스**
```
api-server.jar
├── payment
├── wallet
├── order
└── settlement
```

**Phase 2: 2개 서비스 (Core + Platform)**
```
core-service.jar          platform-service.jar
├── payment               ├── member
├── wallet                ├── catalog
├── order                 └── notification
└── settlement
```

**Phase 3: MSA**
```
payment-service.jar
wallet-service.jar
order-service.jar
settlement-service.jar
```

**핵심:** 패키지 구조를 유지하므로, Gradle 모듈 분리만으로 서비스 분리 가능

## 결과: 논쟁에서 승리하고 ADR 문서화

### 외부 리뷰어의 최종 인정

> "네 요구사항에서는 Wallet은 독립 도메인이다. Wallet별 Hexagonal 구조 유지는 타당하다.
> 'Wallet = Payment 내부 구현'은 오판이었다."

### 생성된 문서

- `docs/adr/0001-modular-monolith-architecture.md`
  - 전체 프로젝트 구조 정의
  - 5가지 대안적 분리 기준 (트래픽, 민감도, 변경 빈도, 팀 구조, 가용성)
  - 점진적 배포 전략 (Phase 1 → 2 → 3+)
  - 신규 BC/서브 도메인 추가 체크리스트

### 최종 아키텍처

| Gradle 모듈 | Spring Modulith 모듈 | 배포 단위 |
|------------|---------------------|----------|
| `bc/core` | `payment`, `wallet`, `order`, `funding` | `bc-core.jar` |
| `bc/settlement` | `settlement` | `bc-settlement.jar` |
| `bc/member` | `auth`, `member`, `friendship` | `bc-member.jar` |
| `bc/catalog` | `product`, `wishlist`, `cart` | `bc-catalog.jar` |

**특징:**
- 각 Spring Modulith 모듈은 독립적인 Hexagonal 구조
- `app.giftify.*` 패턴으로 자동 모듈 인식
- `domain/`, `application/`, `adapter/` 자동 캡슐화
- 이벤트 기반 통신으로 느슨한 결합

## 마무리: 아키텍처 결정의 근거는 "일반론"이 아닌 "요구사항"

### 핵심 교훈

**1. Actor 기준 분석의 중요성**

"누가 이 API를 호출하는가?"를 기준으로 모듈 경계를 결정하면 명확합니다.

| Actor | 모듈 | 이유 |
|-------|------|------|
| 일반 사용자 | 독립 모듈 | 사용자 facing UseCase |
| 내부 시스템 | 같은 모듈 또는 이벤트 | 내부 협력 |

**2. 합성 어노테이션의 실제 동작 확인**

Spring Modulith의 `@ApplicationModuleListener`가 내부적으로 어떤 트랜잭션 전파를 사용하는지 JAR 파일에서 직접 확인했습니다.

```bash
jar xf spring-modulith-events-api-1.3.1-sources.jar \
  org/springframework/modulith/events/ApplicationModuleListener.java
```

결과: `@Async` + `@Transactional(REQUIRES_NEW)` + `@TransactionalEventListener`

**3. 문서화의 가치**

ADR(Architecture Decision Record) 문서를 작성해두니:
- 향후 팀원 온보딩 시 참고 자료
- 외부 리뷰어와의 논쟁에서 논리적 근거 제시
- 결정 배경과 트레이드오프 기록

**4. 트레이드오프 명확화**

| 희생한 것 | 얻은 것 |
|----------|--------|
| 모듈 간 물리적 격리 (현재는 같은 JVM) | 관리 비용 최소화, 트랜잭션 공유 |
| 독립 배포 (현재는 단일 JAR) | 배포 단순함, 모놀리스 이점 |
| 기술 스택 다양성 | 일관된 아키텍처, 학습 비용 감소 |

### 다른 개발자에게

아키텍처 논쟁은 "맞다/틀리다"가 아니라 "요구사항에 맞는가?"로 판단해야 합니다.

외부 리뷰어가 "Wallet은 Payment의 일부"라고 주장한 것은 틀린 말이 아닙니다. 단지 우리의 요구사항(사용자 facing UseCase 존재)을 정확히 파악하지 못했을 뿐입니다.

다음 질문들로 명확성을 확보하세요:

- "사용자가 직접 호출하는 API가 있는가?"
- "다른 모듈의 내부 구현인가, 독립적인 비즈니스 가치를 제공하는가?"
- "팀 구조와 시스템 구조가 일치하는가?"

그리고 결정의 근거와 트레이드오프를 문서로 남기세요. 6개월 후 당신도, 새로운 팀원도, 그 문서를 보며 "왜 이렇게 했는지" 이해할 수 있을 것입니다.

## 참고 자료

### 아키텍처 패턴
- Hexagonal Architecture (Ports and Adapters): Alistair Cockburn
  - https://alistair.cockburn.us/hexagonal-architecture/
- Modular Monolith: Simon Brown
  - https://www.simonbrown.je/presentations/modular-monoliths/
- Conway's Law: Melvin Conway
  - http://www.melconway.com/Home/Conways_Law.html

### Spring Modulith
- Spring Modulith Reference: https://docs.spring.io/spring-modulith/reference/
- Module Structure: https://docs.spring.io/spring-modulith/reference/modules.html
- Event Publication: https://docs.spring.io/spring-modulith/reference/events.html

### DDD
- Vernon, Vaughn. "Implementing Domain-Driven Design" - Chapter 14: Application
- Evans, Eric. "Domain-Driven Design" - Chapter 15: Distillation

### 프로젝트 문서
- ADR: `docs/adr/0001-modular-monolith-architecture.md`
- 프로젝트 아키텍처 가이드: `.claude/CLAUDE.md`
