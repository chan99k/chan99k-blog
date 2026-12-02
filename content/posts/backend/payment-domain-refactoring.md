---
title: "결제 도메인 리팩터링 - 멱등성 키 전략과 Copy-Paste 버그의 교훈"
summary: "결제 시스템에서 \"같은 요청을 여러 번 처리해도 결과가 동일해야 한다\"는 멱등성(Idempotency)은 필수 요구사항입니다. 네트워크 재시도, PG사 웹훅 중복 전송, 사용자의 중복 클릭 등 다양한 이유로 같은 요청이 여러 번 도착할 수 있기 때문입니다."
publishedAt: 2026-02-27
category: backend
tags: ["giftify", "payment", "idempotency", "domain-driven-design", "refactoring", "trust-boundary"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-29-payment-domain-refactoring.md"
---
## 들어가며

결제 시스템에서 "같은 요청을 여러 번 처리해도 결과가 동일해야 한다"는 멱등성(Idempotency)은 필수 요구사항입니다. 네트워크 재시도, PG사 웹훅 중복 전송, 사용자의 중복 클릭 등 다양한 이유로 같은 요청이 여러 번 도착할 수 있기 때문입니다.

이 글에서는 Giftify 프로젝트의 Payment 도메인 리팩터링 과정에서 발견한 멱등성 키 설계의 함정, Copy-Paste로 인한 버그, 그리고 Trust Boundary 개념을 적용한 안전한 BC 간 통신 전략을 소개합니다.

## 멱등성 키의 함정: UUID는 멱등하지 않다

### 문제 발견

초기 `PaymentHistoryKeyGenerator`는 다음과 같이 구현되어 있었습니다:

```java
public class PaymentHistoryKeyGenerator {
    public static String generate(
        String paymentIdempotencyKey,
        PaymentEventType eventType
    ) {
        String uuid = UUID.randomUUID().toString();
        return paymentIdempotencyKey + "-" + eventType.name() + "-" + uuid;
    }
}
```

언뜻 보면 문제없어 보입니다. "멱등성 키"라는 이름도 붙어있고, 키 형식도 잘 정의되어 있습니다. 하지만 실제로는 **전혀 멱등하지 않습니다**.

```
첫 번째 호출: order-12345-PAID-uuid-abc
두 번째 호출: order-12345-PAID-uuid-xyz  <- 다른 키!

같은 입력 → 다른 출력 = 멱등성 X
```

매번 새로운 UUID가 생성되므로, 같은 결제 이벤트를 여러 번 기록하려 할 때 "중복 방지"가 전혀 작동하지 않습니다. DB에 UNIQUE 제약이 있어도 키가 매번 달라서 중복 행이 그대로 삽입됩니다.

### 멱등성의 본질

멱등성 키의 핵심은 **결정성(Determinism)**입니다:

```
동일한 입력 → 항상 동일한 출력
```

진정한 멱등성 키라면:
1. 같은 이벤트에 대해 항상 같은 키를 생성
2. 재시도 시 DB UNIQUE 제약으로 중복 INSERT 방지
3. 실패 후 재시도해도 안전

## 해결책: 호출자 제공 requestId

### 설계 원칙

멱등성 키 생성에서 중요한 통찰은 다음과 같습니다:

> "무엇이 '같은 요청'인지 판단할 수 있는 것은 호출자뿐이다"

Payment 도메인은 "PAID 이벤트가 발생했다"는 사실만 알 뿐, 이 이벤트가 Toss 웹훅에서 온 것인지, 스케줄러에서 온 것인지, 재시도인지 알 수 없습니다. 따라서 호출자가 요청 식별자를 제공해야 합니다.

### 리팩터링 후

```java
public class PaymentHistoryKeyGenerator {
    public static String generate(
        String orderId,
        PaymentEventType eventType,
        String eventId  // 호출자 제공!
    ) {
        Objects.requireNonNull(eventId, "eventId는 필수입니다");
        return orderId + "-" + eventType.name() + "-" + eventId;
    }
}
```

이제 호출자가 eventId를 제공하면:

```java
// Toss 웹훅 핸들러
String eventId = webhookEvent.getEventId();  // Toss가 제공한 고유 ID
payment.markAsPaid(..., eventId);

// 같은 웹훅이 재전송되면
String eventId = webhookEvent.getEventId();  // 동일한 ID
payment.markAsPaid(..., eventId);  // UNIQUE 제약으로 중복 방지
```

### 계층적 멱등성 구조

실제 시스템에서는 두 단계의 멱등성이 필요합니다:

```
Layer 1: Payment 생성 멱등성
┌─────────────────────────────────────┐
│ Key: order-{orderNumber}-pay        │
│ Purpose: 같은 주문에 결제 1개만       │
│ Provider: Order 또는 Client         │
└─────────────────────────────────────┘
           ▼
Layer 2: PaymentHistory 이벤트 멱등성
┌─────────────────────────────────────┐
│ Key: {orderNumber}-PAID-{eventId}   │
│ Purpose: 같은 이벤트 1개만 기록       │
│ Provider: Webhook, Scheduler 등     │
└─────────────────────────────────────┘
```

## Copy-Paste 버그: 숨겨진 시한폭탄

### 버그 발견

리팩터링 과정에서 충격적인 버그를 발견했습니다. `Payment.java`의 모든 상태 변경 메서드에서 `PaymentEventType.PAID`가 하드코딩되어 있었던 것입니다:

```java
public void markAsRefunded(...) {
    String historyKey = PaymentHistoryKeyGenerator.generate(
        this.orderNumber,
        PaymentEventType.PAID,  // ← 버그!
        eventId
    );
    // ...
}

public void markAsCanceled(...) {
    String historyKey = PaymentHistoryKeyGenerator.generate(
        this.orderNumber,
        PaymentEventType.PAID,  // ← 버그!
        eventId
    );
    // ...
}

public void markAsFailed(...) {
    String historyKey = PaymentHistoryKeyGenerator.generate(
        this.orderNumber,
        PaymentEventType.PAID,  // ← 버그!
        eventId
    );
    // ...
}
```

모든 메서드가 PAID 이벤트로 이력을 기록하고 있었습니다. 환불(REFUNDED), 취소(CANCELED), 실패(FAILED) 모두 PAID로 기록되는 심각한 버그였습니다.

### 버그의 원인

전형적인 Copy-Paste 실수입니다. 첫 번째 메서드를 작성한 후 복사해서 나머지를 만들었는데, 핵심 상수를 바꾸는 것을 빠뜨린 것입니다.

```java
// markAsPaid() 작성
PaymentEventType.PAID ✓

// markAsRefunded() 복사 후
PaymentEventType.PAID <- REFUNDED로 바꿔야 하는데 깜빡!

// markAsCanceled() 복사 후
PaymentEventType.PAID <- CANCELED로 바꿔야 하는데 깜빡!
```

### 실제 영향

이 버그의 실제 영향은 무엇이었을까요?

1. **멱등성 키 충돌**: 같은 Payment에 대해 여러 이벤트가 모두 `{orderNumber}-PAID-{eventId}` 키를 사용하려고 시도
2. **UNIQUE 제약 위반**: 두 번째 이벤트부터 DB INSERT 실패 가능
3. **감사 추적 불가**: 이력 테이블에서 실제 어떤 이벤트가 발생했는지 구분 불가

### 수정

```java
public void markAsRefunded(...) {
    String historyKey = PaymentHistoryKeyGenerator.generate(
        this.orderNumber,
        PaymentEventType.REFUNDED,  // 수정
        eventId
    );
    // ...
}

public void markAsCanceled(...) {
    String historyKey = PaymentHistoryKeyGenerator.generate(
        this.orderNumber,
        PaymentEventType.CANCELED,  // 수정
        eventId
    );
    // ...
}
```

### 교훈: Copy-Paste 검증 규칙

이 버그에서 얻은 교훈을 프로젝트 가이드라인에 추가했습니다:

```markdown
## Copy-Paste 검증 규칙

유사한 메서드 패턴 작성 시 반드시 검증:
- 모든 리터럴/상수값이 해당 메서드에 맞게 변경되었는지 확인
- 특히 enum 값, 에러 메시지, 로그 메시지 등 주의
- 테스트 작성 시 고유한 값을 사용하여 copy-paste 오류 조기 발견
```

테스트도 개선했습니다:

```java
@Test
void REFUNDED_이벤트는_REFUNDED_타입으로_기록된다() {
    payment.markAsRefunded(..., "refund-evt-001");

    PaymentHistory history = historyRepository.findByKey(
        "order-123-REFUNDED-refund-evt-001"
    );
    assertThat(history.getEventType()).isEqualTo(PaymentEventType.REFUNDED);
}
```

각 이벤트 타입마다 고유한 eventId를 사용하고, 생성된 키가 올바른 타입을 포함하는지 명시적으로 검증합니다.

## Trust Boundary: 클라이언트를 믿지 말라

### 문제 상황

결제 생성 시 클라이언트가 금액을 전달합니다:

```java
public record CreatePaymentCommand(
    String orderId,
    Money amount,  // <- 이 값을 믿어도 되는가?
    PaymentMethod method
) {}
```

질문: 클라이언트가 보낸 `amount`를 그대로 믿고 결제를 생성해도 될까요?

### Trust Boundary 개념

보안의 기본 원칙 중 하나는 "클라이언트 입력을 절대 신뢰하지 말라"입니다. 클라이언트는:
- 브라우저 개발자 도구로 값을 변조할 수 있음
- 네트워크 중간에서 값이 바뀔 수 있음
- 악의적인 사용자가 임의의 값을 전송할 수 있음

따라서 Trust Boundary를 명확히 구분해야 합니다:

```
┌──────────────────────┬──────────────────────┐
│ 신뢰 불가 영역        │ 신뢰 가능 영역        │
├──────────────────────┼──────────────────────┤
│ expectedAmount       │ Order.orderItems[]   │
│ (클라이언트 전송)     │ (서버 DB 조회)        │
│                      │                      │
│ UI 표시용            │ 실제 금액 계산 원천   │
│ 검증용 참고값         │ 결제 승인 시 사용     │
└──────────────────────┴──────────────────────┘
```

### 실제 검증 로직

```java
@Service
@Transactional
public class CreatePaymentService {

    public PaymentCreatedResult createPayment(
        CreatePaymentCommand command,
        Long memberId
    ) {
        // 1. Order 조회 (Trust Boundary 내부)
        Order order = orderRepository.findById(command.orderId())
            .orElseThrow(() -> new OrderNotFoundException());

        // 2. 소유권 검증
        if (!order.isOwnedBy(memberId)) {
            throw new PaymentException(
                PaymentErrorCode.FORBIDDEN,
                "본인의 주문만 결제할 수 있습니다"
            );
        }

        // 3. 금액 검증 (핵심!)
        Money serverCalculatedAmount = order.getTotalAmount();
        Money clientExpectedAmount = command.amount();

        if (!serverCalculatedAmount.equals(clientExpectedAmount)) {
            throw new PaymentException(
                PaymentErrorCode.AMOUNT_MISMATCH,
                String.format(
                    "요청 금액(%s)과 주문 금액(%s)이 일치하지 않습니다",
                    clientExpectedAmount, serverCalculatedAmount
                )
            );
        }

        // 4. 서버 계산 금액으로 Payment 생성
        Payment payment = Payment.create(
            context,
            serverCalculatedAmount,  // 서버 값 사용!
            serverCalculatedAmount,
            order.getItems().stream()
                .map(OrderItem::toSnapshot)
                .toList()
        );

        return PaymentCreatedResult.from(payment);
    }
}
```

주목할 점:
1. 클라이언트 금액은 **검증**에만 사용
2. 실제 결제 금액은 **서버 DB 조회 결과** 사용
3. 불일치 시 명확한 에러 메시지 반환

### OrderItemSnapshot 패턴

Order의 항목 정보를 Payment가 스냅샷으로 보유하는 이유:

```java
public class Payment {
    private final Long orderId;
    private final String orderNumber;
    private final List<OrderItemSnapshot> orderItems;  // 스냅샷!
}

public record OrderItemSnapshot(
    Long productId,
    String productName,
    Money amount,
    Long quantity
) {}
```

**장점**:
1. **불변성**: 결제 시점의 상품 가격 영구 보존
2. **독립성**: Order가 변경되어도 Payment 영향 없음
3. **감사**: 결제 당시 정확히 무엇을 결제했는지 추적

**예시 시나리오**:
```
1. 사용자가 상품A (10,000원) 주문 생성
2. Payment 생성 시 스냅샷 저장: OrderItemSnapshot(productId=1, amount=10,000원)
3. 판매자가 상품A 가격을 12,000원으로 변경
4. 환불 요청 시: 스냅샷의 10,000원으로 환불 (올바름!)
   만약 스냅샷이 없었다면: Order 조회 시 12,000원 환불 (버그!)
```

## OrderReader 포트: BC 간 안전한 통신

### 문제 배경

모듈러 모놀리스에서 Payment BC가 Order BC의 데이터를 조회해야 할 때, 어떻게 통신해야 할까요?

**나쁜 방법** (직접 참조):
```java
// Payment BC에서
import app.giftify.order.domain.Order;  // BC 경계 위반!

Order order = orderRepository.findById(orderId);
```

**좋은 방법** (포트 인터페이스):
```java
// Payment BC의 포트 정의
public interface OrderReader {
    Optional<OrderInfo> findByOrderId(String orderId);
}

// Order BC의 어댑터 구현
@Component
class OrderReaderAdapter implements OrderReader {
    public Optional<OrderInfo> findByOrderId(String orderId) {
        return orderRepository.findByOrderNumber(orderId)
            .map(Order::toInfo);
    }
}
```

### OrderInfo DTO 설계

BC 간 데이터 전송을 위한 불변 DTO:

```java
public record OrderInfo(
    String orderId,
    Long memberId,
    List<OrderItemSnapshot> orderItems
) {
    // Compact constructor로 validation
    public OrderInfo {
        if (orderId == null || orderId.isBlank()) {
            throw new IllegalArgumentException("orderId는 필수입니다");
        }
        if (orderItems == null || orderItems.isEmpty()) {
            throw new IllegalArgumentException("orderItems는 필수입니다");
        }
        orderItems = List.copyOf(orderItems);  // 방어적 복사
    }

    public Money calculateTotalAmount() {
        return orderItems.stream()
            .map(OrderItemSnapshot::amount)
            .reduce(Money.zero(), Money::plus);
    }
}
```

**특징**:
- Java 14+ record로 불변성 보장
- Compact constructor로 생성 시점 검증
- 방어적 복사로 외부 변경 방지
- 도메인 로직(calculateTotalAmount) 포함 가능

### 계층 배치 전략

```
bc/payment/
├── domain/
│   └── OrderItemSnapshot.java   <- Payment가 영속화하는 값 객체
└── application/
    └── outbound/
        ├── OrderReader.java      <- BC 간 통신 포트
        └── OrderInfo.java        <- 일회성 DTO
```

**OrderInfo vs OrderItemSnapshot 차이**:

| 클래스 | 위치 | 생명주기 | 용도 |
|--------|------|---------|------|
| OrderInfo | application | 일회성 | BC 간 데이터 전송 |
| OrderItemSnapshot | domain | 영속화 | Payment의 값 객체 |

## 실제 적용 사례

### PaymentHistory 테이블 설계

```sql
CREATE TABLE payment_histories (
    id BIGSERIAL PRIMARY KEY,
    payment_id BIGINT NOT NULL,
    history_key VARCHAR(255) NOT NULL,  -- 멱등성 키
    event_type VARCHAR(50) NOT NULL,
    occurred_at TIMESTAMP NOT NULL,
    metadata TEXT,
    CONSTRAINT fk_payment FOREIGN KEY (payment_id) REFERENCES payments(id),
    CONSTRAINT uk_history_key UNIQUE (history_key)  -- 멱등성 보장!
);
```

UNIQUE 제약이 멱등성의 최후 방어선입니다.

### 이벤트 처리 예시

```java
@Component
public class TossWebhookHandler {

    public void handlePaymentSuccessWebhook(TossWebhookEvent event) {
        String eventId = event.getEventId();  // Toss 제공 고유 ID

        Payment payment = paymentRepository
            .findByPaymentKey(event.getPaymentKey())
            .orElseThrow();

        try {
            payment.markAsPaid(
                event.getPaymentKey(),
                event.getApprovalNumber(),
                event.getLastTransactionKey(),
                LocalDateTime.now()
            );
            paymentRepository.save(payment);

        } catch (DataIntegrityViolationException e) {
            // UNIQUE 제약 위반 = 이미 처리된 이벤트
            log.info("이미 처리된 웹훅 이벤트: {}", eventId);
            return;  // 조용히 무시
        }
    }
}
```

재전송된 웹훅은 UNIQUE 제약으로 자동 차단되고, 로그만 남깁니다.

## 배운 점과 향후 개선

### 핵심 설계 원칙

1. **멱등성은 결정성**: UUID가 아닌 결정적 키 사용
2. **책임 분리**: 요청 식별은 호출자, 키 생성 규칙은 도메인
3. **Trust Boundary**: 클라이언트 값은 검증만, 서버 계산값으로 처리
4. **스냅샷 패턴**: 중요 시점 데이터는 불변 스냅샷으로 보존
5. **포트 기반 통신**: BC 간 직접 참조 금지, 포트 인터페이스 사용

### 개선 과제

현재 코드베이스에서 아직 구현되지 않은 부분:

1. **PaymentHistory UNIQUE 제약**: 설계는 완료했으나 DB 마이그레이션 필요
2. **OrderReader 구현**: 현재는 Order를 직접 참조, 포트 패턴 적용 필요
3. **이벤트 재시도 메커니즘**: 실패한 이벤트 자동 재처리
4. **멱등성 테이블 정리**: 오래된 멱등성 키 삭제 배치 작업

## 마치며

이 글에서는 결제 도메인 리팩터링 과정에서 마주한 세 가지 주제를 다뤘습니다:

1. **멱등성 키의 함정**: UUID는 멱등하지 않다. 호출자가 requestId를 제공해야 진정한 멱등성을 보장할 수 있다.
2. **Copy-Paste 버그**: 단순 복사-붙여넣기로 인한 심각한 버그. 명시적 검증 규칙과 테스트로 방지해야 한다.
3. **Trust Boundary**: 클라이언트 입력을 믿지 말고, 서버 DB 조회 결과를 신뢰의 원천으로 삼아야 한다.

특히 멱등성 키 설계는 "이름만 멱등성"이 아닌 "실제로 작동하는 멱등성"을 구현하기 위한 고민의 결과입니다. Copy-Paste 버그는 코드 리뷰와 테스트의 중요성을 다시 한번 일깨워줬고, Trust Boundary 개념은 안전한 시스템 설계의 기초를 다지는 계기가 되었습니다.

다음 글에서는 상태 머신 패턴을 PaymentEventType enum에 내장하여 허용되지 않은 상태 전이를 컴파일 타임에 방지하는 기법을 소개하겠습니다.

## 참고 자료

- Stripe API Idempotency: https://stripe.com/docs/api/idempotent_requests
- Trust Boundaries in Secure Design (Microsoft)
- Domain-Driven Design (Eric Evans) - Bounded Context
- 소스 코드: `bc/core/src/main/java/app/giftify/payment/`
