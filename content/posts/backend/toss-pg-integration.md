---
title: "Toss Payments 연동 설계 - orderId 불일치 문제 해결과 도메인 책임 분리"
summary: "결제 시스템 연동은 전자상거래 플랫폼의 핵심 기능입니다. 특히 PG사(Payment Gateway)와의 통합은 단순해 보이지만, 식별자 관리, 상태 동기화, 도메인 책임 분리 등 여러 설계 결정이 필요합니다. 이 글에서는 Giftify 프로젝트에서 Toss Payments를 연동하면서 마주한 orderId 불일치 문제와 이를 해결하기 위한 설계 과정, 그리고 Payment와 Order 도메인의 책임 분리 여정을 소개합니다."
publishedAt: 2026-02-27
category: backend
tags: ["giftify", "payment", "toss-payments", "domain-driven-design", "spring-boot"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-28-toss-pg-integration.md"
---
## 들어가며

결제 시스템 연동은 전자상거래 플랫폼의 핵심 기능입니다. 특히 PG사(Payment Gateway)와의 통합은 단순해 보이지만, 식별자 관리, 상태 동기화, 도메인 책임 분리 등 여러 설계 결정이 필요합니다. 이 글에서는 Giftify 프로젝트에서 Toss Payments를 연동하면서 마주한 orderId 불일치 문제와 이를 해결하기 위한 설계 과정, 그리고 Payment와 Order 도메인의 책임 분리 여정을 소개합니다.

## 문제의 시작: orderId 불일치

Toss Payments SDK를 사용한 결제 플로우는 다음과 같습니다:

1. 클라이언트가 서버에 결제 요청
2. 서버는 Payment 생성 후 orderId 반환
3. 클라이언트가 Toss SDK로 결제 진행 (orderId 전달)
4. Toss가 paymentKey 발급
5. 클라이언트가 서버에 confirm 요청
6. 서버가 Toss API로 승인 요청

문제는 5번에서 6번으로 넘어가는 시점에 발생했습니다. 서버가 Toss API에 승인 요청할 때 사용한 orderId가 클라이언트가 Toss SDK에 전달한 orderId와 달라서 승인이 실패한 것입니다.

```
[Client -> Toss SDK]  orderId: "GFTFY_123_1705500000"
[Server -> Toss API]  orderId: "GFTFY_123_1705500001"  <- 시간차로 다른 값!
```

초기 설계에서는 orderId를 `{PREFIX}_{PAYMENT_ID}_{TIMESTAMP}` 형식으로 생성했습니다. 문제는 confirm 시점에 새로운 타임스탬프가 생성되면서 orderId가 달라진 것이었습니다.

## 해결책: orderId 저장과 UUID 도입

### 1단계: orderId 영속화

가장 간단한 해결책은 Payment 생성 시점에 생성한 orderId를 DB에 저장하고, confirm 시 저장된 값을 재사용하는 것입니다.

```java
// 결제 생성
Payment payment = Payment.create(context, amount, orderItems);
String orderId = generateOrderId(payment);  // GFTFY_CHARGE_{UUID}
payment.setOrderId(orderId);
paymentRepository.save(payment);

// 결제 승인
Payment payment = paymentRepository.findById(paymentId);
tossPaymentsClient.confirm(
    paymentKey,
    payment.getOrderId(),  // 저장된 orderId 재사용
    amount
);
```

### 2단계: UUID 기반으로 변경

초기 `{PAYMENT_ID}_{TIMESTAMP}` 방식은 두 가지 문제가 있었습니다:

1. **보안**: 내부 PK가 외부에 노출됨
2. **예측 가능성**: 타임스탬프 기반이라 패턴이 쉽게 파악됨

이를 해결하기 위해 UUID 기반으로 변경했습니다:

```
변경 전: GFTFY_CHARGE_123_1705500000000
변경 후: GFTFY_CHARGE_550e8400e29b41d4a716446655440000

장점:
- 보안성 향상 (PK 노출 방지)
- 충돌 가능성 극소
- 타입별 접두사로 그룹핑 가능 (CHARGE, FUNDING)
- Toss 64자 제한 내 (약 45자)
```

## Payment vs Order: 책임의 분리

orderId 문제를 해결하면서, 더 근본적인 질문이 떠올랐습니다:

> "orderId를 생성하는 주체는 누구여야 하는가?"

### 초기 설계: Payment가 모든 책임

초기에는 Payment 도메인이 결제와 관련된 모든 것을 담당했습니다:

```java
public class Payment {
    private Long id;
    private String orderId;      // 직접 생성
    private Long userId;
    private Money amount;
    private PaymentType type;    // CHARGE, FUNDING
    private Long sellerId;       // 펀딩 판매자?
}
```

하지만 이 설계에는 문제가 있었습니다:

1. **sellerId의 어색함**: 캐시 충전(CHARGE)에는 판매자가 없는데, 펀딩(FUNDING)에만 필요한 필드가 Payment에 존재
2. **혼재된 관심사**: "결제"와 "주문"이라는 서로 다른 관심사가 하나의 도메인에 섞임
3. **확장성 제약**: 향후 상품 주문, 기프트카드 구매 등 다양한 결제 타입 추가 시 Payment가 비대해짐

### 최종 설계: Order 도메인 분리

결국 Order 도메인을 별도로 분리하고, 책임을 다음과 같이 나누었습니다:

```
+------------------+                  +------------------+
|      Order       |                  |     Payment      |
+------------------+                  +------------------+
| - orderNumber    |  참조 (ID)       | - orderId        |
| - buyerId        | ---------------> | - orderNumber    |
| - totalAmount    |                  | - memberId       |
| - orderItems[]   |                  | - paidAmount     |
| - sellerId       |                  | - status         |
| - status         |                  | - paymentKey     |
+------------------+                  +------------------+
     (주문 컨텍스트)                      (결제 처리)
```

**Order의 책임**:
- 주문 번호(orderNumber) 생성 (UUID 기반, Toss orderId로 사용)
- 주문 항목(orderItems) 관리
- 구매자/판매자 정보 보유
- 주문 상태(CREATED, PAID, CANCELED 등)

**Payment의 책임**:
- Toss Payments 연동 (승인, 취소)
- 결제 상태(PENDING, PAID, REFUNDED 등)
- 결제 금액 추적 (원금, 실결제액, 환불액)
- 결제 이력(PaymentHistory) 관리

### 주문 항목 스냅샷 패턴

한 가지 흥미로운 설계는 Payment가 Order의 항목 정보를 "스냅샷"으로 보유한다는 점입니다:

```java
public class Payment {
    private Long orderId;                              // Order 참조
    private String orderNumber;                        // Order의 번호
    private List<OrderItemSnapshot> orderItems;       // Order 항목 스냅샷
}

public record OrderItemSnapshot(
    Long productId,
    String productName,
    Money amount,
    Long quantity
) {}
```

왜 참조가 아닌 스냅샷일까요?

1. **불변성**: 결제 시점의 상품 가격과 이름을 영구 보존
2. **독립성**: Order가 나중에 변경되어도 Payment는 영향받지 않음
3. **감사(Audit)**: 결제 당시 정확히 무엇을 결제했는지 추적 가능

## 실제 코드 구현

### Order 도메인

```java
@Entity
@Table(name = "orders")
public class Order extends BaseAggregateRoot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String orderNumber;  // UUID

    @Column(nullable = false)
    private Long buyerId;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL)
    private List<OrderItem> items = new ArrayList<>();

    @Column(unique = true)
    private Long paymentId;  // Payment 역참조

    private static String generateOrderNumber() {
        return UUID.randomUUID().toString();
    }

    public OrderSnapshot toSnapshot() {
        return OrderSnapshot.builder()
            .orderId(id)
            .orderNumber(orderNumber)
            .buyerId(buyerId)
            .orderItemSnapshots(
                items.stream().map(OrderItem::toSnapshot).toList()
            )
            .totalAmount(totalAmount)
            .build();
    }
}
```

### Payment 도메인

```java
public class Payment extends BaseDomainModel {
    private final Long orderId;          // Order 엔티티 ID
    private final String orderNumber;    // Toss orderId로 사용
    private final Long memberId;
    private final Money originAmount;
    private final Money paidAmount;
    private Money refundedAmount;
    private final List<OrderItemSnapshot> orderItems;

    private PaymentStatus status;
    private String paymentKey;
    private String lastTransactionKey;
    private String approveCode;

    public void markAsPaid(String paymentKey, String approveCode,
                           String lastTransactionKey, LocalDateTime paidAt) {
        if (!PaymentEventType.PAID.canApply(this.status)) {
            throw new PaymentException(PaymentErrorCode.NOT_PAYABLE,
                "결제 완료 불가능한 상태입니다: " + this.status);
        }

        this.status = PaymentEventType.PAID.getResultStatus();
        this.paymentKey = paymentKey;
        this.approveCode = approveCode;
        this.lastTransactionKey = lastTransactionKey;
        this.paidAt = paidAt;

        // 도메인 이벤트 발행
        registerEvent(PaymentSucceededEvent.create(...));
    }
}
```

### Toss Payments 연동

```java
@Component
public class TossPaymentsClient {

    public TossConfirmResult confirm(
        String paymentKey,
        String orderId,
        BigDecimal amount
    ) {
        try {
            TossConfirmRequest request = new TossConfirmRequest(
                paymentKey,
                orderId,    // Order.orderNumber 전달
                amount.longValue()
            );

            TossPaymentResponse response = tossPaymentsApi.confirm(request);

            if (response.isSuccess()) {
                return TossConfirmResult.success(
                    paymentKey,
                    response.lastTransactionKey(),
                    response.card().approveNo()
                );
            } else {
                return TossConfirmResult.failure(
                    response.code(),
                    response.message()
                );
            }
        } catch (HttpClientErrorException e) {
            return handleConfirmError(e, paymentKey, orderId);
        }
    }
}
```

### 결제 승인 서비스

```java
@Service
@Transactional
public class ConfirmPaymentService implements ConfirmPaymentUseCase {

    public ConfirmPaymentResult confirm(ConfirmPaymentCommand command) {
        // 1. Payment 조회
        Payment payment = paymentRepository.findById(command.paymentId());

        // 2. 금액 검증
        if (!payment.getPaidAmount().equals(command.amount())) {
            throw new PaymentException(
                PaymentErrorCode.AMOUNT_MISMATCH,
                "요청 금액과 결제 금액이 일치하지 않습니다"
            );
        }

        // 3. Toss Payments 승인 (orderNumber 사용)
        TossConfirmResult result = paymentGateway.confirm(
            command.paymentKey(),
            payment.getOrderNumber(),  // 저장된 orderNumber
            payment.getPaidAmount()
        );

        // 4. 결과에 따라 상태 업데이트
        if (result.isSuccess()) {
            payment.markAsPaid(
                result.paymentKey(),
                result.approveCode(),
                result.lastTransactionKey(),
                LocalDateTime.now()
            );
        } else {
            payment.markAsFailed(LocalDateTime.now());
        }

        paymentRepository.save(payment);
        return ConfirmPaymentResult.from(payment);
    }
}
```

## 결제 타입별 처리

Payment 시스템은 다양한 결제 타입을 지원합니다:

### DEPOSIT_CHARGE (캐시 충전)

```
특징:
- Order 도메인 불필요 (단순 충전)
- orderItems 없음
- sellerId 없음

플로우:
Client -> POST /payments/charge {amount: 10000}
       <- {paymentId: 123, orderNumber: "uuid-xxx"}
Client -> Toss SDK (orderNumber 전달)
       <- paymentKey 수신
Client -> POST /payments/confirm {paymentKey, paymentId, amount}
       <- {status: PAID}
```

### PRODUCT_ORDER (상품 주문)

```
특징:
- Order 도메인 필수
- orderItems 보유
- buyerId, sellerId 모두 존재

플로우:
Client -> POST /orders {items: [...], paymentMethod: CARD}
       <- {orderId: 100, orderNumber: "uuid-yyy"}
Server -> Payment 생성 (orderId=100, orderNumber="uuid-yyy")
       <- {paymentId: 200, orderNumber: "uuid-yyy"}
Client -> Toss SDK (orderNumber="uuid-yyy")
       <- paymentKey
Client -> POST /payments/confirm {paymentKey, paymentId: 200}
Server -> Payment.markAsPaid()
       -> Order.paid(paymentId=200)
```

## 마주한 기술적 도전들

### 1. Repository 명명 충돌

초기에 `JpaXxxRepositoryImpl`로 어댑터를 명명했다가 Spring Data JPA의 자동 구현체와 충돌하는 문제가 발생했습니다.

```java
// 문제: Spring Data JPA가 자동으로 JpaPaymentRepositoryImpl 생성
public interface JpaPaymentRepository extends JpaRepository<JpaPayment, Long> {}
public class JpaPaymentRepositoryImpl { }  // 충돌!

// 해결: Adapter 접미사 사용
public class PaymentRepositoryAdapter implements PaymentRepository {
    private final JpaPaymentRepository jpaRepository;
}
```

### 2. 패키지 스캔 누락

모듈러 모놀리스 구조에서 패키지가 `app.giftify`로 시작하지 않는 경우 Spring 컴포넌트 스캔에서 누락되는 문제가 있었습니다.

```java
// Application.java
@SpringBootApplication
@ComponentScan(basePackages = {
    "app.giftify",
    "com.giftify.legacy"  // 레거시 패키지 명시적 추가
})
public class GiftifyApplication { }
```

### 3. Lombok 어노테이션 프로세서

Domain 클래스에서 `@Slf4j`를 사용하려 했으나 `log` 변수를 찾을 수 없다는 에러가 발생했습니다.

```kotlin
// build.gradle.kts
dependencies {
    // 둘 다 필요!
    compileOnly("org.projectlombok:lombok")
    annotationProcessor("org.projectlombok:lombok")
}
```

## 배운 점과 향후 방향

### 설계 원칙

1. **식별자는 영속화하라**: 외부 시스템과 연동하는 식별자는 생성 시점에 저장하고 재사용
2. **도메인 책임을 명확히 하라**: Payment는 결제, Order는 주문 - 각자의 역할에 집중
3. **스냅샷으로 불변성 확보**: 중요한 시점의 데이터는 스냅샷으로 보존
4. **상태 전이는 이벤트 기반으로**: `PaymentEventType`이 허용된 상태 전이를 정의

### 개선 여지

현재 구현에서 개선할 수 있는 부분들:

1. **멱등성 보장**: 동일한 paymentKey로 여러 번 confirm 요청 시 처리 (다음 글에서 다룰 예정)
2. **재시도 메커니즘**: Toss API 호출 실패 시 자동 재시도
3. **웹훅 처리**: Toss에서 보내는 비동기 웹훅 이벤트 처리
4. **부분 취소**: 주문 항목 일부만 취소하는 시나리오

## 마치며

이 글에서는 Toss Payments 연동 과정에서 마주한 orderId 불일치 문제와 이를 해결하기 위한 설계 여정을 살펴보았습니다. 단순해 보이는 "결제 승인"이라는 기능 뒤에는 식별자 관리, 도메인 책임 분리, 상태 동기화 등 많은 설계 결정이 숨어있습니다.

특히 Payment와 Order 도메인을 분리하면서 각 도메인의 책임이 명확해지고, 향후 확장에도 유연하게 대응할 수 있는 구조를 만들 수 있었습니다. orderId는 Order가 생성하고, Payment는 이를 참조하여 Toss와 통신하며, 중요한 시점의 데이터는 스냅샷으로 보존하는 패턴은 다른 외부 연동 시나리오에도 적용할 수 있을 것입니다.

다음 글에서는 결제 시스템의 또 다른 핵심 주제인 멱등성(Idempotency) 보장과 동시성 제어에 대해 다루겠습니다.

## 참고 자료

- Toss Payments 공식 문서: https://docs.tosspayments.com/
- Domain-Driven Design (Eric Evans)
- 소스 코드: `bc/core/src/main/java/app/giftify/payment/`
