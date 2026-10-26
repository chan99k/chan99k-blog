---
title: "서브 도메인을 어떻게 나눌 것인가: Spring Modulith 모듈 경계 설정 ADR"
summary: "Payment BC 안에 payment, wallet, settlement 서브 도메인이 있을 때, 이들을 각각 독립된 Spring Modulith 모듈로 만들어야 할까, 아니면 하나로 통합해야 할까? Giftify 프로젝트의 ADR-0001을 통해 \"Actor 기준 분석\"이라는 명확한 기준을 제시하고, Gradle 모듈과 Spring Modulith 모듈의 관계를 정립한 과정을 공유합니다."
publishedAt: 2026-02-27
category: architecture
tags: ["architecture", "adr", "spring-modulith", "subdomain", "modular-monolith"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-03-modular-monolith-adr.md"
---
## 요약

Payment BC 안에 payment, wallet, settlement 서브 도메인이 있을 때, 이들을 각각 독립된 Spring Modulith 모듈로 만들어야 할까, 아니면 하나로 통합해야 할까? Giftify 프로젝트의 ADR-0001을 통해 "Actor 기준 분석"이라는 명확한 기준을 제시하고, Gradle 모듈과 Spring Modulith 모듈의 관계를 정립한 과정을 공유합니다.

## 본문

### 문제: 서브 도메인의 경계는 어디까지?

모듈러 모놀리스를 도입하기로 결정했다면, 다음 질문에 부딪힙니다:

> "Payment BC 안에 payment, wallet, settlement가 있다. 이들을 각각 독립 모듈로 만들어야 하나, 아니면 Payment 하나로 통합해야 하나?"

이 질문은 단순해 보이지만, 프로젝트의 확장성과 복잡도에 큰 영향을 미칩니다.

**Option 1: 모듈 레벨 통합 Hexagonal**
```
payment/
├── application/          ← PaymentFacade가 모든 유즈케이스 통합
├── domain/
│   ├── payment/
│   ├── wallet/
│   └── settlement/
└── adapter/              ← 통합 Adapter
```

**Option 2: 서브 도메인별 독립 Hexagonal**
```
payment/
└── src/main/java/app/giftify/
    ├── payment/          ← 독립 모듈 1
    │   ├── domain/
    │   ├── application/
    │   └── adapter/
    ├── wallet/           ← 독립 모듈 2
    │   ├── domain/
    │   ├── application/
    │   └── adapter/
    └── settlement/       ← 독립 모듈 3
        ├── domain/
        ├── application/
        └── adapter/
```

어떤 것이 정답일까요? **"상황에 따라 다르다"**가 정답입니다. 하지만 이는 무책임한 답변입니다. 우리는 명확한 기준이 필요합니다.

### 해결책: Actor 기준 분석

Giftify 프로젝트에서는 **"해당 서브 도메인이 독립적인 사용자 facing 유즈케이스를 가지는가?"**를 기준으로 삼았습니다.

```
+------------------------------------------------------------------+
|  해당 서브 도메인이 독립적인 사용자 facing 유즈케이스를 가지는가?  |
+------------------------------------------------------------------+
                              |
              +---------------+---------------+
              |                               |
              v                               v
        ✅ 예: 독립 모듈                 ❌ 아니오: 통합 고려
        (wallet, wishlist, cart)        (settlement → payment 내부?)
```

#### 사례 1: Wallet - 독립 모듈

Wallet 서브 도메인을 분석해 봅시다:

| API 엔드포인트 | 호출 주체 | Payment와 관계 |
|---------------|----------|---------------|
| `POST /api/wallet/charge` | **사용자** | 무관 |
| `POST /api/wallet/withdraw` | **사용자** | 무관 |
| `GET /api/wallet/balance` | **사용자** | 무관 |
| `DeductWalletUseCase` | Payment 내부 | 연관 |

사용자가 직접 지갑을 충전하고, 출금하고, 잔액을 조회합니다. 이는 결제와 무관한 **독립적인 유즈케이스**입니다.

**결론: Wallet은 독립 Spring Modulith 모듈로 분리한다.**

```java
// 사용자 facing API
@RestController
@RequestMapping("/api/wallet")
public class WalletController {
    @PostMapping("/charge")
    public ResponseEntity<WalletResponse> charge(@RequestBody ChargeRequest request) {
        // 독립적인 UseCase
        return walletChargeUseCase.charge(request.toCommand());
    }
}

// Payment 내부에서 사용
@Service
public class PaymentService {
    private final WalletDeductUseCase walletDeductUseCase;  // Wallet 모듈 호출

    public void processPayment(PaymentCommand command) {
        walletDeductUseCase.deduct(command.memberId(), command.amount());
    }
}
```

#### 사례 2: Settlement - 통합 고려

Settlement(정산) 서브 도메인을 보면:

| 기능 | 호출 주체 | Payment와 관계 |
|-----|----------|---------------|
| 정산 스케줄링 | 시스템 (Scheduler) | Payment 데이터 필요 |
| 정산 내역 조회 | 관리자 | Payment 데이터 필요 |
| 정산 승인/거부 | 관리자 | Payment 상태 변경 |

사용자는 Settlement를 직접 사용하지 않습니다. 이는 **Payment의 내부 구현 디테일**에 가깝습니다.

**결론: Settlement는 Payment 모듈 내부로 통합하거나, 필요 시 독립 모듈로 분리 (프로젝트 초기에는 통합 권장)**

### Gradle 모듈 vs Spring Modulith 모듈

많은 개발자들이 혼동하는 부분입니다: "Gradle 모듈 = Spring Modulith 모듈인가?"

**답: 아닙니다. 둘은 다른 레벨의 경계입니다.**

```
+------------------------------------------------------------------+
|  논리적 분리(Spring Modulith) ≠ 물리적 분리(Gradle 모듈)         |
|                                                                  |
|  - Spring Modulith: 의존성 검증, 캡슐화, 이벤트 기반 통신        |
|  - Gradle 모듈: 배포 단위, 빌드 단위, JAR 파일                  |
+------------------------------------------------------------------+
```

#### Giftify의 실제 구조

```
Gradle 모듈: bc/member (하나의 JAR 파일)
    │
    ├─── Spring Modulith 모듈: app.giftify.auth
    ├─── Spring Modulith 모듈: app.giftify.member
    └─── Spring Modulith 모듈: app.giftify.friendship
```

| Gradle 모듈 | Spring Modulith 모듈 | 배포 단위 |
|------------|---------------------|----------|
| `bc/member` | `auth`, `member`, `friendship` | `bc-member.jar` |
| `bc/catalog` | `product`, `wishlist`, `cart` | `bc-catalog.jar` |
| `bc/core` | `funding`, `order`, `payment`, `wallet` | `bc-core.jar` |
| `bc/settlement` | `settlement` | `bc-settlement.jar` |
| `bc/notification` | `notification` | `bc-notification.jar` |

#### 실제 파일 구조

```
bc/member/
├── build.gradle.kts              ← Gradle 모듈 경계
└── src/main/java/app/giftify/
    ├── auth/                      ← Spring Modulith 모듈 경계
    │   ├── domain/
    │   ├── application/
    │   └── adapter/
    ├── member/                    ← Spring Modulith 모듈 경계
    │   ├── domain/
    │   ├── application/
    │   └── adapter/
    └── friendship/                ← Spring Modulith 모듈 경계
        ├── domain/
        ├── application/
        └── adapter/
```

**Spring Modulith 자동 인식:**

```java
// Spring Modulith는 app.giftify 하위의 각 패키지를 자동으로 모듈로 인식
// - app.giftify.auth       → 모듈
// - app.giftify.member     → 모듈
// - app.giftify.friendship → 모듈

// 하위 패키지는 자동으로 internal 처리
// - app.giftify.member            → 외부 공개
// - app.giftify.member.domain     → internal
// - app.giftify.member.application → internal
// - app.giftify.member.adapter    → internal
```

### 실전 적용: Giftify의 모든 BC 분석

#### bc/member: Auth + Member + Friendship

```
auth/       독립 모듈 ✅
├── 사용자 facing: POST /api/auth/login
├── 독립성: OAuth 토큰 발급/검증
└── 이유: 인증 제공자 변경 시 격리 필요

member/     독립 모듈 ✅
├── 사용자 facing: GET /api/members/me, PATCH /api/members/me
├── 독립성: 회원 정보 관리
└── 이유: Auth와 독립적인 프로필 관리

friendship/ 독립 모듈 ✅
├── 사용자 facing: POST /api/friendship/request
├── 독립성: 친구 관계 관리
└── 이유: Member와는 다른 도메인 로직
```

#### bc/catalog: Product + Wishlist + Cart

```
product/    독립 모듈 ✅
├── 사용자 facing: GET /api/products, GET /api/products/{id}
├── 독립성: 상품 정보 조회
└── 이유: 핵심 도메인, 다른 모듈의 기반

wishlist/   독립 모듈 ✅
├── 사용자 facing: POST /api/wishlist, DELETE /api/wishlist/{id}
├── 독립성: 위시리스트 관리
└── 이유: Product 조회 + 사용자별 큐레이션

cart/       독립 모듈 ✅
├── 사용자 facing: POST /api/cart, DELETE /api/cart/{itemId}
├── 독립성: 장바구니 관리
└── 이유: Wishlist와 유사하지만 별도 생명주기
```

#### bc/core: Funding + Order + Payment + Wallet

```
funding/    독립 모듈 ✅
├── 사용자 facing: POST /api/funding, POST /api/funding/{id}/contribute
├── 독립성: 펀딩 생성/참여
└── 이유: Giftify의 핵심 도메인

order/      독립 모듈 ✅
├── 사용자 facing: GET /api/orders, GET /api/orders/{id}
├── 독립성: 주문 내역 조회
└── 이유: Funding 완료 후 별도 생명주기

payment/    독립 모듈 ✅
├── 사용자 facing: POST /api/payments/confirm
├── 독립성: 결제 승인/취소
└── 이유: PG사 연동, 민감한 도메인

wallet/     독립 모듈 ✅
├── 사용자 facing: POST /api/wallet/charge, GET /api/wallet/balance
├── 독립성: 지갑 충전/출금
└── 이유: Payment와 무관한 독립 기능
```

#### bc/settlement: Settlement

```
settlement/ 독립 모듈 (현재)
├── 사용자 facing: 관리자 API만 존재
├── 독립성: Payment 데이터 기반 정산
└── 이유: 초기에는 Payment 내부로 통합 고려했으나,
          복잡도 증가로 독립 Gradle 모듈로 분리
```

### Spring Modulith 모듈 간 통신

모듈을 나눴다면, 어떻게 통신할까요?

| 통신 유형 | 사용 시점 | 구현 방식 |
|----------|----------|----------|
| **동기** | 조회 (Query) | Port Interface + Adapter |
| **비동기** | 명령 (Command) | `@ApplicationModuleListener` |

#### 예시 1: Wishlist → Product (동기 조회)

```java
// wishlist 모듈에서 product 정보 필요
// Port 인터페이스 정의 (wishlist/application/port/out/)
public interface ProductPort {
    ProductInfo findById(Long productId);
    List<ProductInfo> findByIds(List<Long> productIds);
}

// Adapter 구현 (wishlist/adapter/out/api/)
@Component
public class ProductApiAdapter implements ProductPort {
    private final GetProductUseCase getProductUseCase;  // product 모듈의 UseCase

    @Override
    public ProductInfo findById(Long productId) {
        Product product = getProductUseCase.getProductById(productId);
        return new ProductInfo(product.getId(), product.getName(), product.getPrice());
    }
}
```

#### 예시 2: Payment → Funding (비동기 명령)

```java
// Payment 완료 시 Funding 상태 업데이트
// 이벤트 정의 (bc/shared/event/)
public record PaymentCompletedEvent(
    Long paymentId,
    Long fundingId,
    Money amount,
    Instant occurredAt
) {}

// Payment 모듈에서 이벤트 발행
@Service
@Transactional
public class PaymentService {
    private final ApplicationEventPublisher eventPublisher;

    public void confirmPayment(PaymentId paymentId) {
        payment.markAsPaid();
        paymentRepository.save(payment);

        eventPublisher.publishEvent(new PaymentCompletedEvent(
            payment.getId(),
            payment.getFundingId(),
            payment.getAmount(),
            Instant.now()
        ));
    }
}

// Funding 모듈에서 이벤트 구독
@Component
public class PaymentCompletedEventListener {
    private final FundingRepository fundingRepository;

    @ApplicationModuleListener  // Spring Modulith
    public void handle(PaymentCompletedEvent event) {
        Funding funding = fundingRepository.findById(event.fundingId());
        funding.increaseAmount(event.amount());
        fundingRepository.save(funding);
    }
}
```

### 배포 전략: 점진적 분리

현재는 모놀리스지만, MSA로 전환할 계획입니다.

#### Phase 1: 모놀리스 (현재)

```
giftify-application.jar
├── bc-member (auth, member, friendship)
├── bc-catalog (product, wishlist, cart)
├── bc-core (funding, order, payment, wallet)
├── bc-settlement (settlement)
├── bc-notification (notification)
└── bc-shared
```

#### Phase 2: 2개 묶음 분리 (1차 목표)

```
giftify-core-service.jar          giftify-platform-service.jar
├── bc-member                      ├── bc-settlement
├── bc-catalog                     ├── bc-notification
└── bc-core (funding, order만)    └── bc-core (payment, wallet만)
```

**분리 기준: 트래픽 특성**
- Core Service: 사용자 트래픽 집중 (조회 위주)
- Platform Service: 정합성 중요 (결제/정산)

#### Phase 3: 완전한 MSA (장기 목표)

```
member-service.jar      catalog-service.jar     funding-service.jar
payment-service.jar     settlement-service.jar  notification-service.jar
```

**핵심: Gradle 의존성만 조정하면 됨**

```kotlin
// 변경 전: bootstrap/api-server/build.gradle.kts
dependencies {
    implementation(project(":bc:member"))
    implementation(project(":bc:catalog"))
    implementation(project(":bc:core"))
}

// 변경 후: bootstrap/member-service/build.gradle.kts
dependencies {
    implementation(project(":bc:member"))    // 이것만 포함
    implementation(project(":bc:shared"))
    implementation(project(":support:web"))
}
```

도메인 로직(Service, UseCase)은 **수정 불필요**합니다. 이미 Spring Modulith로 경계를 명확히 했기 때문입니다.

### Spring Modulith 모듈 구조 검증

아키텍처는 "문서"가 아니라 "테스트"로 강제되어야 합니다.

#### 1. 자동 모듈 구조 검증

```java
@Test
void verify_spring_modulith_structure() {
    ApplicationModules modules = ApplicationModules.of(Application.class);
    modules.verify();  // 모듈 간 의존성 자동 검증
}
```

실행하면:
- 모듈 간 순환 참조 감지
- 허용되지 않은 의존성 감지
- Internal 패키지 외부 접근 감지

#### 2. 모듈 의존성 시각화

```java
@Test
void print_module_dependencies() {
    ApplicationModules modules = ApplicationModules.of(Application.class);

    modules.forEach(module -> {
        System.out.println("Module: " + module.getName());
        module.getDependencies(modules).forEach(dep ->
            System.out.println("  depends on -> " + dep.getName())
        );
    });
}
```

출력 예시:
```
Module: wishlist
  depends on -> product
  depends on -> shared

Module: payment
  depends on -> wallet
  depends on -> shared

Module: auth
  (no dependencies)
```

### 실전 교훈

#### 1. "완벽한 분리"를 추구하지 마라

초기에는 통합하고, 필요할 때 분리하는 것이 현명합니다.

```
초기 (통합)                나중 (분리)
payment/                  payment/
├── domain/               └── ...
│   ├── payment/
│   ├── wallet/          wallet/  (독립 모듈로 분리)
│   └── settlement/      └── ...
```

#### 2. Gradle 모듈은 최소화, Spring Modulith 모듈은 자유롭게

- Gradle 모듈: 배포 단위이므로 너무 많으면 관리 부담
- Spring Modulith 모듈: 논리적 경계이므로 자유롭게 분리

#### 3. Actor 기준은 "가이드라인"이지 "절대 규칙"이 아니다

Settlement처럼 "관리자 facing API"만 있는 경우, 프로젝트 초기에는 통합하고 나중에 분리하는 것도 합리적입니다.

## 마무리

서브 도메인을 나누는 기준은 "기술적 깔끔함"이 아니라 **"비즈니스 요구사항"**입니다.

**핵심 기준 요약:**
1. **Actor 기준**: 독립적인 사용자 facing API가 있는가?
2. **Gradle vs Spring Modulith**: 물리적 vs 논리적 경계 구분
3. **점진적 분리**: 초기에는 통합, 필요 시 분리

Giftify 프로젝트는 이 기준으로:
- 6개 Gradle 모듈 (배포 단위)
- 13개 Spring Modulith 모듈 (논리적 경계)
- MSA 전환 시 Gradle 의존성만 조정하면 되는 구조

를 달성했습니다.

**"일반론이 아니라 요구사항이다."** 이 원칙을 잊지 마세요.

## 참고자료

- [ADR (Architecture Decision Records) - Michael Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)
- [Spring Modulith Reference](https://docs.spring.io/spring-modulith/reference/)
- [Domain-Driven Design - Eric Evans](https://www.domainlanguage.com/ddd/)
- [Implementing Domain-Driven Design - Vaughn Vernon](https://www.informit.com/store/implementing-domain-driven-design-9780321834577)
- [Modular Monoliths - Simon Brown](https://www.youtube.com/watch?v=5OjqD-ow8GE)
- [Giftify Backend Repository](https://github.com/giftify/backend) (실제 구현 예시)
