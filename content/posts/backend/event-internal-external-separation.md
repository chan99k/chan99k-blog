---
title: "이벤트 설계의 함정: 소비자별 분리에서 Internal/External 아키텍처로"
summary: "\"결제 완료\" 라는 하나의 사건을 PaymentConfirmedForSettlement, PaymentConfirmedForOrder, PaymentCompletedForFunding 등 소비자별로 분리했더니 발행 누락 버그가 발생했습니다. 이벤트가 \"누가 소비하는가\"를 알게 되면서 발행자-소비자 결합도가 증가한 것입니다. Internal/External 이벤트 아키텍처로 전환하여 BC 경계를 기준으로 분리함으로써 결합도를 낮추고, 향후 서비스 분리까지 대비할 수 있게 되었습니다."
publishedAt: 2026-02-27
category: backend
tags: ["event-driven-architecture", "spring-modulith", "ddd", "integration-event", "domain-event", "bounded-context", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-18-event-internal-external-separation.md"
---
## 요약

"결제 완료" 라는 하나의 사건을 `PaymentConfirmedForSettlement`, `PaymentConfirmedForOrder`, `PaymentCompletedForFunding` 등 소비자별로 분리했더니 발행 누락 버그가 발생했습니다. 이벤트가 "누가 소비하는가"를 알게 되면서 발행자-소비자 결합도가 증가한 것입니다. Internal/External 이벤트 아키텍처로 전환하여 BC 경계를 기준으로 분리함으로써 결합도를 낮추고, 향후 서비스 분리까지 대비할 수 있게 되었습니다.

---

## 배경: 팀 회의에서의 요청

프로젝트는 Spring Modulith 기반 모듈러 모놀리스로 구성되어 있습니다. Payment BC에서 결제 승인 이벤트를 발행하면, 여러 리스너가 이를 소비합니다:

```
PaymentService
  |
  +--> eventPublisher.publish(PaymentConfirmedEvent)
         |
         +---> PaymentHistoryEventListener (결제 이력 저장)
         +---> WalletEventHandler (지갑 충전)
         +---> SettlementSnapshotListener (정산 스냅샷 생성)
```

팀 회의에서 이런 피드백이 나왔습니다:

> "이벤트 리스너에 따라 이벤트 종류를 다원화해 달라. 같은 이벤트를 여러 리스너가 듣는 구조는 의존성이 불명확하다."

얼핏 합리적으로 들렸습니다. 그래서 소비자별로 이벤트를 분리했습니다.

---

## 첫 번째 시도: 소비자별 이벤트 분리

### 구현

```java
// "결제 확인" 이라는 하나의 사건을 5개 이벤트로 분리

public record PaymentConfirmedForSettlement(...) {}
public record PaymentConfirmedForOrder(...) {}
public record PaymentCompletedForFunding(...) {}
public record PaymentCanceledForOrder(...) {}
public record PaymentRefundedForSettlement(...) {}

// PaymentService.java
@Transactional
public void confirmPayment(...) {
    payment.confirm();

    // 5개 이벤트 모두 발행해야 함
    eventPublisher.publishEvent(new PaymentConfirmedForSettlement(...));
    eventPublisher.publishEvent(new PaymentConfirmedForOrder(...));
    eventPublisher.publishEvent(new PaymentCompletedForFunding(...));
    // ...
}
```

### 문제 1: 발행 누락 버그

얼마 지나지 않아 버그 리포트가 올라왔습니다:

> "결제는 정상 완료되는데 정산 스냅샷이 생성되지 않습니다."

코드를 확인하니 `PaymentConfirmedForSettlement` 발행 코드가 **누락**되어 있었습니다.

```java
// 개발자가 실수로 누락
eventPublisher.publishEvent(new PaymentConfirmedForOrder(...));
eventPublisher.publishEvent(new PaymentCompletedForFunding(...));
// PaymentConfirmedForSettlement는 발행 안 됨!
```

5개 이벤트를 모두 발행해야 하는데, 하나를 빠뜨린 것입니다. 컴파일 에러도 나지 않았습니다.

### 문제 2: 결합도 증가

더 근본적인 문제를 발견했습니다. 이벤트 이름 자체에 **소비자가 명시**되어 있었습니다:

```
PaymentConfirmedForSettlement  <-- "Settlement를 위한" 이벤트
PaymentConfirmedForOrder       <-- "Order를 위한" 이벤트
```

이것은 이벤트 주도 아키텍처의 대표적 **안티패턴**입니다:

> "Publishers should not make any assumptions around how events will be processed by a consumer. This kind of assumed knowledge couples services together via events."
> — CodeOpinion, "Anti-patterns in Event-Driven Architecture"

발행자(Payment)가 소비자(Settlement, Order, Funding)를 알게 되면서:

1. **새 소비자 추가 시** → 발행 코드 수정 필요 (Open-Closed Principle 위반)
2. **소비자 제거 시** → 발행 코드에서도 제거해야 함 (결합)
3. **소비자 이름 변경 시** → 이벤트 이름도 변경 (연쇄 수정)

---

## 두 번째 시도: 행위 기반 통합

### 개선 방향

소비자가 아니라 **"무슨 일이 일어났는가"** 중심으로 이벤트를 설계해야 합니다.

```
[Before: 소비자 중심]
"누가 이 이벤트를 소비하는가?"
  → PaymentConfirmedForSettlement
  → PaymentConfirmedForOrder

[After: 사건 중심]
"무슨 일이 일어났는가?"
  → PaymentPaidExternalEvent
```

### 구현

5개 이벤트를 3개로 통합했습니다:

```java
// 변경 전 (소비자별 5개)          변경 후 (행위 기반 3개)
PaymentConfirmedForSettlement ─┐
PaymentConfirmedForOrder      ─┼──> PaymentPaidExternalEvent
PaymentCompletedForFunding    ─┘

PaymentCanceledForOrder       ────> PaymentCanceledExternalEvent

PaymentRefundedForSettlement  ────> PaymentRefundedExternalEvent
```

발행 코드가 단순해졌습니다:

```java
@Transactional
public void confirmPayment(...) {
    payment.confirm();

    // 하나의 사건만 발행
    eventPublisher.publishEvent(new PaymentPaidExternalEvent(
        payment.getId(),
        UUID.randomUUID(),  // eventId
        LocalDateTime.now(),
        orderNumber,
        memberId,
        amount,
        payment.getType(),
        payment.getMethod(),
        paymentKey,
        transactionKey
    ));
}
```

리스너는 관심 있는 이벤트만 구독합니다:

```java
// SettlementSnapshotEventListener.java
@ApplicationModuleListener
void on(PaymentPaidExternalEvent event) {
    settlementService.createSnapshot(event);
}

// OrderEventListener.java
@ApplicationModuleListener
void on(PaymentPaidExternalEvent event) {
    orderService.updateStatus(event.orderNumber(), PAID);
}

// FundingEventListener.java
@ApplicationModuleListener
void on(PaymentPaidExternalEvent event) {
    fundingService.completeFunding(event.orderNumber());
}
```

**새 리스너 추가 시** → 발행 코드 수정 불필요 ✓

---

## 코드 리뷰에서의 질문

PR을 올리니 이런 질문이 나왔습니다:

> "이벤트는 '나 어떤 일을 수행했다!'를 알려주는 용도로 알고 있었는데,
> 내부/외부 이벤트로 구분할 수 있다는 점을 새롭게 알게 되었습니다.
> 이벤트가 '나는 내부용이야', '나는 외부용이야'처럼 자신의 용도를 알아야 하는 이유가 궁금합니다!"

좋은 질문입니다. 사실 **이벤트 자체는 자신의 용도를 알지 못합니다.** Internal/External 구분은 이벤트의 속성이 아니라 **아키텍처의 결정**입니다.

---

## Internal vs External 이벤트

### DDD의 관점: Domain Event vs Integration Event

Domain-Driven Design에서는 이벤트를 두 가지로 구분합니다:

1. **Domain Event** (내부 이벤트)
   - 같은 Bounded Context 내부에서만 유의미한 사건
   - 트랜잭션 내 동기 처리 가능
   - 예: `PaymentConfirmedEvent` → `PaymentHistoryEventListener`

2. **Integration Event** (외부 이벤트)
   - 다른 Bounded Context와 통신하기 위한 공개 계약
   - 비동기 처리, 멱등성 보장 필요
   - 예: `PaymentPaidExternalEvent` → `SettlementSnapshotListener` (다른 BC)

### 우리 프로젝트의 구조

```
bc/core (Payment BC)
  +-- domain/event/          <-- Internal Events
  |     PaymentConfirmedEvent
  |     PaymentCanceledEvent
  |
  +-- adapter/inbound/event/  <-- Internal Listeners
        PaymentHistoryEventListener  (같은 BC)

bc/shared (공유 모듈)
  +-- domain/event/payment/   <-- External Events
        PaymentPaidExternalEvent
        PaymentCanceledExternalEvent

bc/settlement (Settlement BC)
  +-- adapter/inbound/event/  <-- External Listener
        SettlementSnapshotEventListener  (다른 BC)
```

### 세 가지 차이점

#### 1. 담고 있는 정보가 다르다

```java
// Internal: BC 내부 처리에 필요한 정보만
public record PaymentConfirmedEvent(
    Long paymentId,
    Long memberId,
    String orderNumber,
    PaymentType paymentType,
    Money paidAmount,
    LocalDateTime paidAt
) implements PaymentInternalEvent {}

// External: 소비자에게 필요한 정보 + 멱등성 보장
public record PaymentPaidExternalEvent(
    Long paymentId,
    UUID eventId,          // 멱등성 보장용
    LocalDateTime occurredAt,
    String orderNumber,
    Long memberId,
    Money paidAmount,
    PaymentType type,
    PaymentMethod method,
    String paymentKey,     // 외부 BC가 필요로 하는 정보
    String transactionKey
) implements PaymentExternalEvent {}
```

**왜 eventId가 필요한가?**

Internal 이벤트는 같은 트랜잭션 내에서 동기 처리되므로 중복 수신이 불가능합니다. 하지만 External 이벤트는 향후 Kafka 등 네트워크를 통해 전달될 때 중복 수신 가능성이 있습니다.

```java
// 멱등성 보장 구현
@ApplicationModuleListener
void on(PaymentPaidExternalEvent event) {
    if (eventPublicationRepository.existsByEventId(event.eventId())) {
        log.warn("Duplicate event ignored: {}", event.eventId());
        return;  // 중복 이벤트 무시
    }

    settlementService.createSnapshot(event);
    eventPublicationRepository.save(event.eventId());
}
```

#### 2. 변경 영향 범위가 다르다

```
[Internal Event 변경 시]
PaymentConfirmedEvent에 필드 추가:
  → bc/core/PaymentHistoryEventListener만 확인
  → 같은 BC 내부이므로 자유롭게 변경 가능

[External Event 변경 시]
PaymentPaidExternalEvent에 필드 추가:
  → bc/settlement/SettlementSnapshotListener
  → bc/order/OrderEventListener (향후 추가 가능)
  → bc/funding/FundingEventListener (향후 추가 가능)
  → 모든 구독 BC를 확인해야 함 (Breaking Change!)
```

External Event는 **공개 API 계약**과 같습니다. 변경 시 모든 소비자를 확인해야 합니다.

#### 3. 전달 방식이 달라진다

```
[현재: 모놀리스]
Internal Event → Spring ApplicationEvent (in-process, 동기)
External Event → Spring ApplicationEvent (in-process, 동기)

[향후: 서비스 분리]
Internal Event → Spring ApplicationEvent (in-process, 동기)  <-- 그대로
External Event → Kafka 등 메시지 브로커 (네트워크, 비동기)  <-- 변경
```

Settlement BC를 별도 서비스로 분리할 때:

```java
// Spring Modulith의 @Externalized 어노테이션 사용
@ApplicationModuleListener
@Externalized("payment-events")  // Kafka topic
void on(PaymentPaidExternalEvent event) {
    settlementService.createSnapshot(event);
}
```

이렇게 하면 Spring Modulith가 자동으로:
1. Internal Event는 in-process로 유지
2. External Event만 Kafka로 발행

**이미 준비된 설계:**
- `record` 타입: 직렬화 가능 (JSON으로 변환 용이)
- `eventId`: 멱등성 보장
- `occurredAt`: 이벤트 순서 보장

---

## Spring Modulith Event Publication Registry

Spring Modulith는 **Outbox 패턴**을 기본 제공합니다.

### Outbox 패턴이란?

이벤트 발행을 DB 트랜잭션에 포함시켜 원자성을 보장하는 패턴입니다:

```
[Without Outbox]
BEGIN TRANSACTION
  UPDATE payment SET status = 'CONFIRMED';
COMMIT;
eventPublisher.publish(...);  <-- 트랜잭션 외부, 실패 시 유실!

[With Outbox]
BEGIN TRANSACTION
  UPDATE payment SET status = 'CONFIRMED';
  INSERT INTO event_publication (event_type, serialized_event, ...);
COMMIT;
  → 성공 시 비동기로 이벤트 발행
  → 실패 시 polling으로 재시도
```

### 테이블 구조

Spring Modulith가 자동 생성하는 테이블:

```sql
CREATE TABLE event_publication (
    id UUID PRIMARY KEY,
    event_type VARCHAR(255),
    listener_id VARCHAR(255),
    publication_date TIMESTAMP,
    serialized_event TEXT,  -- JSON 직렬화된 이벤트
    completion_date TIMESTAMP
);
```

### 동작 흐름

```
1. 이벤트 발행
   eventPublisher.publishEvent(new PaymentPaidExternalEvent(...))
     ↓
2. DB에 기록 (트랜잭션 내)
   INSERT INTO event_publication (...)
     ↓
3. 트랜잭션 커밋
     ↓
4. 리스너 실행
   @ApplicationModuleListener void on(PaymentPaidExternalEvent event)
     ↓
5-a. 성공 시: completion_date 업데이트
5-b. 실패 시: completion_date NULL 유지 → 재시도 대상
```

재시도는 Spring의 `@Scheduled`로 구현됩니다:

```java
@Scheduled(fixedDelay = 10000)  // 10초마다
public void retryFailedPublications() {
    eventPublicationRepository
        .findByCompletionDateIsNull()
        .forEach(publication -> {
            // 이벤트 재발행
            eventPublisher.publishEvent(
                deserialize(publication.getSerializedEvent())
            );
        });
}
```

---

## 실제 코드 구현

### 1. Event 정의

```java
// bc/shared/domain/event/payment/PaymentExternalEvent.java
public sealed interface PaymentExternalEvent
    permits PaymentPaidExternalEvent,
            PaymentCanceledExternalEvent,
            PaymentRefundedExternalEvent {}

// bc/shared/domain/event/payment/PaymentPaidExternalEvent.java
public record PaymentPaidExternalEvent(
    Long paymentId,
    UUID eventId,
    LocalDateTime occurredAt,
    String orderNumber,
    Long memberId,
    Money paidAmount,
    PaymentType type,
    PaymentMethod method,
    String paymentKey,
    String transactionKey
) implements PaymentExternalEvent {}
```

### 2. Event 발행

```java
// bc/core/application/service/PaymentService.java
@Service
@Transactional
public class PaymentService {

    private final ApplicationEventPublisher eventPublisher;

    public void confirmPayment(String paymentKey, String orderNumber, Money amount) {
        Payment payment = paymentRepository.findByOrderNumber(orderNumber);
        payment.confirm(paymentKey, amount);

        // Internal Event
        eventPublisher.publishEvent(new PaymentConfirmedEvent(
            payment.getId(),
            payment.getMemberId(),
            orderNumber,
            payment.getType(),
            amount,
            LocalDateTime.now()
        ));

        // External Event
        eventPublisher.publishEvent(new PaymentPaidExternalEvent(
            payment.getId(),
            UUID.randomUUID(),
            LocalDateTime.now(),
            orderNumber,
            payment.getMemberId(),
            amount,
            payment.getType(),
            payment.getMethod(),
            paymentKey,
            payment.getTransactionKey()
        ));
    }
}
```

### 3. Event 소비

```java
// bc/settlement/adapter/inbound/event/SettlementSnapshotEventListener.java
@Component
public class SettlementSnapshotEventListener {

    private final SettlementService settlementService;
    private final EventPublicationRepository eventPublicationRepository;

    @ApplicationModuleListener
    void on(PaymentPaidExternalEvent event) {
        // 멱등성 검증
        if (eventPublicationRepository.existsByEventId(event.eventId())) {
            return;
        }

        // 비즈니스 로직
        settlementService.createSnapshot(SettlementSnapshot.from(event));

        // 처리 기록
        eventPublicationRepository.save(event.eventId());
    }
}
```

### 4. 아키텍처 테스트

```java
// bootstrap/src/test/java/ArchitectureTest.java
@ArchTest
void internal_events는_bc_shared에_위치하면_안된다(JavaClasses classes) {
    noClasses()
        .that().implement(PaymentInternalEvent.class)
        .should().resideInPackage("..bc.shared..")
        .check(classes);
}

@ArchTest
void external_events는_record_타입이어야_한다(JavaClasses classes) {
    classes()
        .that().implement(PaymentExternalEvent.class)
        .should().beRecords()
        .check(classes);
}
```

---

## 교훈

### 1. 이벤트는 "무슨 일이 일어났는가"만 표현해야 한다

```
✗ BAD: PaymentConfirmedForSettlement
✓ GOOD: PaymentPaidExternalEvent
```

이벤트 이름에 소비자(`~For...`)를 포함하지 마세요.

### 2. Internal/External 구분은 BC 경계를 기준으로

```
같은 BC 내부 → Internal Event
다른 BC 간 통신 → External Event
```

소비자가 누구인지가 아니라, BC 경계를 넘는지가 기준입니다.

### 3. External Event에는 멱등성 보장이 필수

```java
UUID eventId,           // 중복 감지
LocalDateTime occurredAt  // 순서 보장
```

### 4. 서비스 분리를 대비한 설계

```java
record PaymentPaidExternalEvent(...)  // 직렬화 가능
```

`record`는 불변이고 직렬화가 쉬워 Kafka 등 메시지 브로커로 전환 시 유리합니다.

### 5. 발행 누락 방지

하나의 사건 = 하나의 이벤트. 소비자가 추가되어도 발행 코드는 변경하지 않습니다.

---

## 참고 자료

- [Microsoft - Domain events: Design and implementation](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/domain-events-design-implementation)
- [CodeOpinion - Anti-patterns in Event-Driven Architecture](https://codeopinion.com/beware-anti-patterns-in-event-driven-architecture/)
- [Ben Morris - Event-driven architecture message design anti-patterns](https://www.ben-morris.com/event-driven-architecture-and-message-design-anti-patterns-and-pitfalls/)
- [Spring Modulith Documentation](https://docs.spring.io/spring-modulith/reference/)
- [Baeldung - Event Externalization with Spring Modulith](https://www.baeldung.com/spring-modulith-event-externalization)
- [Axual - Implementing Outbox Pattern with Apache Kafka and Spring Modulith](https://axual.com/blog/implementing-outbox-pattern-with-apache-kafka-and-spring-modulith)
