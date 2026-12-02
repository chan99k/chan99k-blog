---
title: "결제 상태 머신 패턴 - Enum에 상태 전이 규칙 내장하기"
summary: "결제 시스템에서 상태 관리는 매우 중요합니다. PENDING에서 PAID로, PAID에서 REFUNDED로 - 이러한 상태 전이는 특정 규칙을 따라야 하며, 잘못된 전이는 데이터 무결성을 해칩니다. 예를 들어 PENDING 상태인 결제를 REFUNDED로 직접 변경하면 안 됩니다(환불은 이미 결제된 것만 가능)."
publishedAt: 2026-02-27
category: backend
tags: ["giftify", "payment", "state-machine", "enum", "domain-driven-design", "java"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-30-payment-state-machine-pattern.md"
---
## 들어가며

결제 시스템에서 상태 관리는 매우 중요합니다. PENDING에서 PAID로, PAID에서 REFUNDED로 - 이러한 상태 전이는 특정 규칙을 따라야 하며, 잘못된 전이는 데이터 무결성을 해칩니다. 예를 들어 PENDING 상태인 결제를 REFUNDED로 직접 변경하면 안 됩니다(환불은 이미 결제된 것만 가능).

이 글에서는 상태 전이 규칙을 주석이 아닌 **실행 가능한 코드**로 표현하여, 컴파일 타임에 검증하고 런타임에 강제하는 State Machine 패턴을 Java enum으로 구현한 과정을 소개합니다.

## 문제: 주석과 코드의 불일치

### 초기 구현

초기 PaymentEventType enum은 다음과 같았습니다:

```java
public enum PaymentEventType {
    CREATED,      // Payment 생성
    PAID,         // PENDING → PAID (결제 완료)
    FAILED,       // PENDING → FAILED (결제 실패)
    CANCELED,     // PENDING → CANCELED (취소)
    REFUNDED      // PAID → REFUNDED (환불)
}
```

상태 전이 규칙이 주석으로만 표현되어 있습니다. 문제는 무엇일까요?

### 문제점들

**1. 주석은 실행되지 않는다**

```java
// 서비스 레이어에서
payment.markAsRefunded();  // payment.status가 PENDING이어도 막을 방법이 없음
```

주석에는 "PAID → REFUNDED"라고 써있지만, 코드는 이를 강제하지 않습니다. 개발자가 주석을 읽지 않거나, 실수로 잘못된 상태에서 호출하면 버그가 발생합니다.

**2. 검증 로직의 분산**

상태 전이 검증이 여러 곳에 흩어집니다:

```java
// Payment.java
public void markAsRefunded() {
    if (this.status != PaymentStatus.PAID) {
        throw new IllegalStateException("환불은 결제 완료 상태에서만 가능합니다");
    }
    this.status = PaymentStatus.REFUNDED;
}

// CancelService.java
public void cancelPayment(Payment payment) {
    if (payment.getStatus() != PaymentStatus.PENDING) {
        throw new IllegalStateException("취소는 대기 중인 결제만 가능합니다");
    }
    payment.markAsCanceled();
}
```

같은 규칙이 여러 곳에 반복되고, 변경 시 누락 위험이 있습니다.

**3. 주석은 낡는다**

시간이 지나면서 코드는 변경되지만 주석은 업데이트되지 않아 불일치가 발생합니다:

```java
// 주석: PAID → REFUNDED
REFUNDED      // 실제로는 PARTIALLY_CANCELED → REFUNDED도 가능하게 변경됨
```

## 해결책: PaymentEventType에 규칙 내장

### 최종 구현

실제 Giftify 프로젝트의 구현입니다:

```java
public enum PaymentEventType {
    CREATED(null, PaymentStatus.PENDING),
    PAID(PaymentStatus.PENDING, PaymentStatus.PAID),
    FAILED(PaymentStatus.PENDING, PaymentStatus.FAILED),
    CANCELED(PaymentStatus.PENDING, PaymentStatus.CANCELED),
    CANCEL_AFTER_PAID(PaymentStatus.PAID, PaymentStatus.CANCELED),
    CANCEL_FAILED(PaymentStatus.PAID, PaymentStatus.PAID),
    PARTIAL_CANCEL(PaymentStatus.PAID, PaymentStatus.PARTIALLY_CANCELED),
    PARTIAL_CANCEL_AGAIN(PaymentStatus.PARTIALLY_CANCELED, PaymentStatus.PARTIALLY_CANCELED),
    FINAL_CANCEL(PaymentStatus.PARTIALLY_CANCELED, PaymentStatus.CANCELED);

    private final PaymentStatus fromStatus;
    private final PaymentStatus toStatus;

    PaymentEventType(PaymentStatus fromStatus, PaymentStatus toStatus) {
        this.fromStatus = fromStatus;
        this.toStatus = toStatus;
    }

    public boolean canApply(PaymentStatus currentStatus) {
        return fromStatus == currentStatus;
    }

    public PaymentStatus getResultStatus() {
        return toStatus;
    }

    public boolean changesState() {
        return fromStatus != toStatus;
    }

    public PaymentStatus getFromStatus() {
        return fromStatus;
    }
}
```

### 상태 전이 다이어그램

```
                    CREATED
                       │
                       ▼
                   PENDING ──────────────┐
                  /   │   \              │
              PAID    │    FAILED        │
             /  │  \  │                  │
            /   │   \ │                  │
   RECEIVED  PAID  CANCELED <────────────┘
               │      ▲
               │      │
    PARTIALLY_CANCELED│
         │     │      │
         │(추가 부분) │
         │     │      │
         └─────┴──────┘
                      │
                  CANCELED
```

### Payment 도메인에서의 활용

```java
public class Payment {
    private PaymentStatus status;

    public void markAsPaid(String paymentKey, String approveCode,
                           String lastTransactionKey, LocalDateTime paidAt) {
        // canApply()로 상태 전이 가능 여부 검증
        if (!PaymentEventType.PAID.canApply(this.status)) {
            throw new PaymentException(
                PaymentErrorCode.NOT_PAYABLE,
                "결제 완료 불가능한 상태입니다: " + this.status
            );
        }

        // getResultStatus()로 다음 상태 획득
        this.status = PaymentEventType.PAID.getResultStatus();
        this.paymentKey = paymentKey;
        this.approveCode = approveCode;
        this.lastTransactionKey = lastTransactionKey;
        this.paidAt = paidAt;

        registerEvent(PaymentSucceededEvent.create(...));
    }

    public void markAsCanceled(CancelType cancelType, String reason) {
        // 비즈니스 로직: 취소 타입에 따라 다른 이벤트
        PaymentEventType eventType = (cancelType == CancelType.REFUND)
            ? PaymentEventType.CANCEL_AFTER_PAID
            : PaymentEventType.CANCELED;

        if (!eventType.canApply(this.status)) {
            throw new PaymentException(
                PaymentErrorCode.NOT_CANCELABLE,
                "취소 불가능한 상태입니다: " + this.status
            );
        }

        this.status = eventType.getResultStatus();
        registerEvent(PaymentCanceledEvent.create(...));
    }
}
```

## 부분 취소: 복잡한 상태 전이의 예

실제 프로젝트에서 마주한 복잡한 시나리오는 **부분 취소**였습니다.

### 부분 취소 요구사항

```
시나리오:
1. 사용자가 상품 3개(각 10,000원) 주문: 총 30,000원 결제
2. 상품 1개 취소: 10,000원 환불 (남은 금액: 20,000원)
3. 상품 1개 더 취소: 10,000원 환불 (남은 금액: 10,000원)
4. 마지막 상품 취소: 10,000원 환불 (완전 취소)

상태 전이:
PAID → PARTIALLY_CANCELED → PARTIALLY_CANCELED → CANCELED
```

### 구현

```java
public void markAsPartiallyCanceled(
    String newTransactionKey,
    Money cancelAmount,
    CancelType cancelType,
    String reason
) {
    Money newRefundedTotal = this.refundedAmount.plus(cancelAmount);

    // 환불 금액에 따라 이벤트 타입 결정
    PaymentEventType eventType = getCancelingEventType(newRefundedTotal);

    if (!eventType.canApply(this.status)) {
        throw new PaymentException(
            PaymentErrorCode.NOT_CANCELABLE,
            "취소 불가능한 상태입니다: " + this.status
        );
    }

    this.status = eventType.getResultStatus();
    this.refundedAmount = newRefundedTotal;
    this.lastTransactionKey = newTransactionKey;

    registerEvent(PaymentCanceledEvent.create(...));
}

private PaymentEventType getCancelingEventType(Money money) {
    if (money.equals(this.paidAmount)) {
        // 전액 환불
        return (this.status == PaymentStatus.PARTIALLY_CANCELED)
            ? PaymentEventType.FINAL_CANCEL
            : PaymentEventType.CANCEL_AFTER_PAID;
    } else if (money.isLessThan(this.paidAmount)) {
        // 부분 환불
        return (this.status == PaymentStatus.PARTIALLY_CANCELED)
            ? PaymentEventType.PARTIAL_CANCEL_AGAIN
            : PaymentEventType.PARTIAL_CANCEL;
    } else {
        throw new PaymentException(
            PaymentErrorCode.CANCEL_AMOUNT_EXCEEDED,
            "취소 금액이 결제 금액을 초과합니다."
        );
    }
}
```

## 특수 케이스: CANCEL_FAILED

흥미로운 이벤트 타입은 `CANCEL_FAILED`입니다:

```java
CANCEL_FAILED(PaymentStatus.PAID, PaymentStatus.PAID),
```

상태가 변경되지 않습니다 (`fromStatus == toStatus`). 이는 "취소를 시도했지만 실패했다"는 사실을 이력에 기록하되, 결제 상태는 PAID를 유지하기 위함입니다. 감사(Audit) 목적으로 중요한 이벤트입니다.

## 장점과 한계

### 장점

1. **컴파일 타임 검증**: IDE 자동완성 지원
2. **단일 진실의 원천**: 상태 전이 규칙이 PaymentEventType enum 한 곳에만 존재
3. **테스트 용이성**: `assertThat(eventType.canApply(currentStatus)).isTrue()`
4. **Self-Documenting Code**: 주석 없이도 코드가 상태 전이를 설명

### 한계와 대응

복잡한 조건부 전이는 도메인 서비스나 Payment 메서드에서 추가 검증으로 해결합니다.

## 마치며

주석으로만 표현되던 상태 전이 규칙을 실행 가능한 코드로 변환하면서 얻은 것은 안전성, 명확성, 유지보수성, 테스트 용이성입니다. State Machine 패턴을 enum으로 구현하는 것은 Java의 타입 시스템을 활용한 우아한 해결책이며, 상태 관리가 필요한 모든 도메인에 적용할 수 있는 범용 패턴입니다.

다음 글에서는 멱등성 보장을 위한 응답 전략과 동시성 제어 기법을 다루겠습니다.

## 참고 자료

- State Pattern (Gang of Four)
- Effective Java (Joshua Bloch) - Item 34: Use enums instead of int constants
- 소스 코드: `bc/core/src/main/java/app/giftify/payment/domain/PaymentEventType.java`
