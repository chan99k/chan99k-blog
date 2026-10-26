---
title: "결제 취소 흐름의 숨겨진 Gap: lastTransactionKey와 이벤트 체인 단절 분석"
summary: "Giftify 결제 시스템의 취소 흐름을 분석하는 과정에서, PG사(토스페이먼츠)의 lastTransactionKey 관리가 누락되고, PG 취소 API 호출 자체가 이벤트 체인에 연결되지 않은 아키텍처 Gap을 발견했다. 부분취소 지원을 위해 필요한 설계 변경을 도출한 분석 기록이다."
publishedAt: 2026-02-27
category: payment
tags: ["payment", "cancel", "toss-payments", "event-driven", "gap-analysis"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-15-payment-cancel-gap-analysis.md"
---
## 요약

Giftify 결제 시스템의 취소 흐름을 분석하는 과정에서, PG사(토스페이먼츠)의 `lastTransactionKey` 관리가 누락되고, PG 취소 API 호출 자체가 이벤트 체인에 연결되지 않은 아키텍처 Gap을 발견했다. 부분취소 지원을 위해 필요한 설계 변경을 도출한 분석 기록이다.

## 배경

### Giftify 결제 아키텍처

Giftify는 모듈러 모놀리스(Hexagonal + Spring Modulith) 아키텍처를 사용한다. 결제 관련 모듈 간 통신은 Spring Event 기반이다.

```
Order ──(이벤트)──> Payment ──(이벤트)──> Wallet
                       │
                       v
                 Toss Payments (외부 PG)
```

결제 취소는 두 경로로 트리거된다:
- **경로 A**: 사용자 주문 취소 → Order → (이벤트) → Payment
- **경로 B**: 결제 타임아웃 → PaymentTimeoutScheduler → CancelPaymentService 직접 호출

### lastTransactionKey란?

토스페이먼츠에서 모든 결제 트랜잭션(승인, 취소, 부분취소)에 고유하게 부여하는 키다. 부분취소 시 가장 마지막 트랜잭션의 키를 함께 보내야 한다.

```
결제 승인 → lastTransactionKey: "txn_001"
1차 부분취소 → lastTransactionKey: "txn_002"  (요청 시 "txn_001" 필요)
2차 부분취소 → lastTransactionKey: "txn_003"  (요청 시 "txn_002" 필요)
```

## 발견된 Gap

### Gap 1: lastTransactionKey 미갱신

Payment 도메인의 `markAsPaid()` 메서드에서 `paymentKey`와 `approveCode`는 저장하지만, `lastTransactionKey`는 저장하지 않았다. 이로 인해 부분취소 API 호출 시 필요한 최신 트랜잭션 키를 알 수 없다.

### Gap 2: PG 취소 API 미연결

`CancelPaymentService`가 도메인 상태만 변경하고 실제 PG 취소 API를 호출하지 않는 구조였다. 이벤트 체인이 단절되어 있었다.

```
현재 구현:
Order.cancel() → OrderCanceledEvent → Payment.markAsCanceled()
                                       └── 도메인 상태만 변경 (PG API 호출 X)

필요한 구현:
Order.cancel() → OrderCanceledEvent → Payment.markAsCanceled()
                                       └── PG 취소 API 호출
                                       └── lastTransactionKey 갱신
                                       └── PaymentCanceledExternalEvent 발행
```

### Gap 3: 부분취소 상태 부재

`PaymentEventType`에 `PARTIALLY_CANCELED` 상태가 없어서, 전액 취소와 부분 취소를 구분할 수 없었다.

## 해결 방안

### 1. lastTransactionKey 관리

```java
// Payment 도메인에 lastTransactionKey 필드 추가
public void updateLastTransactionKey(String lastTransactionKey) {
    this.lastTransactionKey = lastTransactionKey;
}
```

### 2. PG 취소 API 연결

```
Payment 취소 흐름 (TO-BE):
┌──────────────────────────────────────────┐
│ CancelPaymentService                     │
│  1. Payment.markAsCanceled()             │
│  2. TossPaymentsClient.cancel(           │
│       paymentKey, lastTransactionKey,     │
│       cancelReason, cancelAmount)         │
│  3. Payment.updateLastTransactionKey(     │
│       response.lastTransactionKey)        │
│  4. publish(PaymentCanceledEvent)         │
└──────────────────────────────────────────┘
```

### 3. PARTIALLY_CANCELED 상태 추가

PaymentEventType enum에 `PARTIALLY_CANCELED` 상태를 추가하고, 상태 전이 규칙에 반영한다.

## 교훈

1. **외부 API 스펙과 도메인 모델의 정합성 검증이 필수**: PG사 API가 요구하는 필드를 도메인 모델이 관리하지 않으면 기능 확장 시 차단된다.
2. **이벤트 체인의 완전성 검증**: 이벤트 기반 아키텍처에서 "이벤트 발행 → 수신 → 처리 → 외부 API 호출"의 전체 체인이 연결되어 있는지 확인해야 한다.
3. **상태 머신 설계 시 미래 상태를 고려**: 부분취소 같은 향후 요구사항을 미리 상태 머신에 반영하면 확장이 용이하다.

## 참고자료

- [Toss Payments Cancel API](https://docs.tosspayments.com/reference#%EA%B2%B0%EC%A0%9C-%EC%B7%A8%EC%86%8C)
- [Spring Modulith Event Externalization](https://docs.spring.io/spring-modulith/reference/events.html)
- Giftify 프로젝트: `CancelPaymentService`, `TossPaymentsClient`, `Payment.java`
