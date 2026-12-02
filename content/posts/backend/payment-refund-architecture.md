---
title: "Consumer/Handler 패턴으로 결제 환불 아키텍처 재설계하기"
summary: "선물 펀딩 플랫폼 Giftify의 결제 시스템에서 펀딩 만료 시 자동 환불 기능을 구현하던 중, BC(Bounded Context) 간 결합도가 높고 이벤트 리스너 네이밍이 불명확한 문제를 발견했습니다. Order BC 도입을 앞두고 미래 확장성을 고려하여 Consumer/Handler 패턴을 도입하고, orderId를 orderUuid로 명확히 변경하여 아키텍처를 개선한 과정을 공유합니다."
publishedAt: 2026-02-27
category: backend
tags: ["architecture", "event-driven", "hexagonal", "ddd", "refactoring", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-12-payment-refund-architecture.md"
---
## 요약

선물 펀딩 플랫폼 Giftify의 결제 시스템에서 펀딩 만료 시 자동 환불 기능을 구현하던 중, BC(Bounded Context) 간 결합도가 높고 이벤트 리스너 네이밍이 불명확한 문제를 발견했습니다. Order BC 도입을 앞두고 미래 확장성을 고려하여 Consumer/Handler 패턴을 도입하고, `orderId`를 `orderUuid`로 명확히 변경하여 아키텍처를 개선한 과정을 공유합니다.

## 배경: 자동 환불 기능이 필요한 순간

Giftify는 여러 사람이 함께 선물 금액을 모으는 펀딩 플랫폼입니다. 펀딩이 목표 금액에 도달하지 못하고 만료되면, 참여자들이 결제한 금액을 자동으로 환불해야 합니다. PR #144에서 결제 도메인의 핵심 이벤트(`PaymentSucceededEvent`, `PaymentFailedEvent`, `PaymentCanceledEvent`)를 발행하는 구조는 완성했지만, 실제 환불 기능을 연결하려고 보니 여러 문제가 드러났습니다.

### 기존 구조의 문제점

**1. BC 간 직접 결합**

기존 설계에서는 Payment BC가 Funding BC의 `FundingExpiredEvent`를 직접 수신하는 구조였습니다:

```
FundingExpiredEvent(fundingId) → PaymentRefundEventListener
```

이 구조는 Payment BC가 Funding 도메인의 개념(`fundingId`)을 알아야 하므로, 두 BC 사이의 결합도가 높아집니다. 게다가 Payment 엔티티에는 `orderId`만 있고 `fundingId`가 없어서, `fundingId`로 Payment를 조회할 방법조차 없었습니다.

**2. 리스너 네이밍의 모호함**

`PaymentRefundEventListener`라는 이름만으로는 어떤 이벤트를 듣는지 알 수 없었습니다. 외부 BC 이벤트인지 내부 이벤트인지, 어떤 소스에서 오는지 파악하기 어려웠습니다.

**3. orderId 네이밍의 혼동**

향후 Order BC가 도입되면 다음과 같은 구조가 예상됩니다:

```java
// Order 도메인
public class Order {
    private Long id;        // DB PK
    private String orderId; // PG 식별용 대체키
}

// Payment 도메인
public class Payment {
    private String orderId; // 자체 생성 UUID
}
```

`orderId`라는 이름이 PK인지 대체키인지 혼동을 유발할 수 있습니다.

## 문제 분석: 어떻게 개선할 것인가

핵심 질문은 이것이었습니다:

> "Order BC 없이도 환불 아키텍처를 미리 구축하되, Order BC 연동 시 코드 변경을 최소화하려면 어떻게 설계해야 하는가?"

### 접근법 A vs B: 이벤트 흐름 재설계

**접근법 A: Payment가 FundingExpiredEvent 직접 수신 (기존)**

```
FundingExpiredEvent(fundingId) → PaymentRefundEventListener
```

- 장점: 단순함
- 단점: BC 결합도 높음, fundingId → orderId 매핑 불가

**접근법 B: Order BC를 통한 간접 수신 (선택)**

```
FundingExpiredEvent → Order BC → OrderCanceledEvent → Payment BC
```

- 장점: BC 간 느슨한 결합, Payment는 orderUuid만 알면 됨, 확장성 높음
- 단점: Order BC 필요 (현재 미구현)

Order BC가 아직 존재하지 않지만, 미래의 확장성을 위해 **접근법 B**를 선택했습니다. 현재는 플레이스홀더로 남겨두고, Order BC 도입 시 최소한의 수정으로 완성할 수 있도록 구조를 잡아두기로 했습니다.

### Consumer/Handler 패턴 도입

메시지 브로커가 바뀌어도 비즈니스 로직에 영향이 없도록 계층을 분리했습니다:

| 구분 | 패턴 | 레이어 | 책임 |
|------|------|--------|------|
| 외부 BC 이벤트 | `{이벤트명}Consumer` | Adapter | 기술적 수신 (Spring Event, Kafka 등) |
| 내부 BC 이벤트 | `{이벤트명}Handler` | Application | 비즈니스 로직 처리 |

이렇게 하면 나중에 Spring Event에서 Kafka로 전환할 때 Consumer만 수정하고 Handler는 그대로 유지할 수 있습니다.

## 해결 과정: 구조를 잡고 TODO를 남기다

### 1. 아키텍처 설계

전체 흐름을 다이어그램으로 정리했습니다:

```
Funding BC
  ↓ FundingExpiredEvent
Order BC (미구현)
  ↓ OrderCanceledEvent
OrderCanceledEventConsumer (Adapter Layer)
  ↓
PaymentRefundHandler (Application Layer)
  ↓
PaymentRefundUseCase (Domain Layer)
  ↓ PaymentRefundedEvent
PaymentRefundedEventHandler
  ↓ 예치금 복구
```

### 2. orderUuid 네이밍 결정

여러 대안을 검토했습니다:

- `externalOrderId`: 너무 김
- `pgOrderId`: PG 외 용도에도 사용 가능하므로 부정확
- `orderUuid`: UUID 형태임을 명확히 표현, PK와 구분 가능 ✅

### 3. 플레이스홀더 구현

Order BC가 도입되면 단 3줄만 수정하면 되도록 구조를 잡았습니다:

```java
// OrderCanceledEventConsumer.java (현재)
public class OrderCanceledEventConsumer {
    // TODO: Order BC 도입 후 활성화
    // @ApplicationModuleListener
    public void consume(OrderCanceledEvent event) {
        paymentRefundHandler.handle(event);
    }
}
```

Order BC 도입 시 할 일:
1. `OrderCanceledEvent` 정의 (shared 모듈)
2. `@ApplicationModuleListener` 어노테이션 주석 해제
3. 끝!

## 코드 구현: 무엇을 만들었나

### 생성된 파일

**1. PaymentRefundHandler.java** (Application Layer)

환불 비즈니스 로직을 처리합니다:

```java
@Component
@RequiredArgsConstructor
public class PaymentRefundHandler {
    private final PaymentRefundUseCase paymentRefundUseCase;

    public void handle(OrderCanceledEvent event) {
        RefundPaymentCommand command = RefundPaymentCommand.builder()
            .orderUuid(event.getOrderUuid())
            .refundReason("펀딩 만료")
            .build();

        paymentRefundUseCase.refund(command);
    }
}
```

**2. PaymentRefundedEventHandler.java** (Application Layer)

환불 완료 후 예치금을 복구합니다:

```java
@Component
@RequiredArgsConstructor
public class PaymentRefundedEventHandler {
    @ApplicationModuleListener
    public void handle(PaymentRefundedEvent event) {
        // 예치금 사용 결제였다면 예치금 복구
        if (event.getPaymentMethod() == PaymentMethod.WALLET) {
            walletService.restore(event.getMemberId(), event.getAmount());
        }
    }
}
```

**3. OrderCanceledEventConsumer.java** (Adapter Layer)

Order BC의 이벤트를 수신하는 플레이스홀더:

```java
@Component
@RequiredArgsConstructor
public class OrderCanceledEventConsumer {
    private final PaymentRefundHandler paymentRefundHandler;

    // TODO: Order BC 도입 후 @ApplicationModuleListener 추가
    public void consume(OrderCanceledEvent event) {
        paymentRefundHandler.handle(event);
    }
}
```

### 수정된 파일

**Payment.java**:
- `orderId` → `orderUuid` 필드명 변경
- `createWalletOnlyPayment()` → `createGiftifyCashOnlyPayment()` 도메인 용어 반영

**Repository**:
- `findByOrderUuid(String orderUuid)` 메서드 추가

**Controller, Service**:
- orderUuid 변경사항 반영

### 삭제된 파일

- `PaymentRefundEventListener.java`: Consumer/Handler 패턴으로 대체
- `WalletRefundEventListener.java`: 역할 명확화

## 교훈: 이 리팩토링에서 배운 것

### 1. "일을 미루지 말고, 구조를 잡아놓고 TODO를 남기자"

Order BC가 없다고 환불 기능을 완전히 나중으로 미룰 수도 있었습니다. 하지만 지금 구조를 잡아두면:
- 나중에 돌아왔을 때 복잡한 리팩토링이 필요 없습니다
- Order BC 개발자가 연결만 하면 되므로 커뮤니케이션 비용이 줄어듭니다
- 아키텍처의 방향성이 명확해집니다

### 2. Consumer/Handler 분리로 메시지 브로커 독립성 확보

Kafka로 전환하더라도:
- Consumer의 어노테이션만 `@KafkaListener`로 변경
- Handler의 비즈니스 로직은 무변경

이는 Hexagonal Architecture의 핵심 원칙인 "기술 세부사항으로부터 도메인 로직 격리"를 실천한 것입니다.

### 3. 네이밍은 코드의 문서다

`orderUuid`라는 명확한 이름 하나가:
- PK와의 혼동을 방지
- UUID 형태임을 즉시 인지
- Order BC 연동 시 코드 가독성 향상

### 4. BC 간 결합도를 낮추는 것이 확장성의 핵심

Payment BC가 `fundingId`를 모르게 하고, `orderUuid`만 알게 함으로써:
- Payment BC는 Order BC에만 의존
- Funding BC와 직접 결합 제거
- 나중에 다른 타입의 주문(일반 상품 구매 등)도 같은 Payment BC로 처리 가능

## 참고 자료

- [Hexagonal Architecture - Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)
- [Domain-Driven Design - Eric Evans](https://www.domainlanguage.com/ddd/)
- [Enterprise Integration Patterns - Gregor Hohpe](https://www.enterpriseintegrationpatterns.com/)
- Giftify 프로젝트 소스 코드: `bc/money/` 모듈


(첨부: Pasted image 20260301135013.png)


