---
title: "결제 시스템의 멱등성 전략: UUID에서 requestId 기반 키로의 전환"
summary: "결제 시스템에서 PG 웹훅 재시도로 인한 중복 이벤트 기록 문제를 해결하기 위해, UUID 기반의 비결정적 멱등성 키를 requestId 기반의 결정적 키로 리팩터링한 사례를 공유합니다. 이 변경을 통해 진정한 의미의 멱등성을 달성하고, 호출자가 \"같은 요청\"을 명확히 정의할 수 있게 되었습니다."
publishedAt: 2026-02-27
category: backend
tags: ["backend", "payment", "idempotency", "architecture", "ddd"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-04-payment-idempotency-key-strategy.md"
---
## 요약

결제 시스템에서 PG 웹훅 재시도로 인한 중복 이벤트 기록 문제를 해결하기 위해, UUID 기반의 비결정적 멱등성 키를 requestId 기반의 결정적 키로 리팩터링한 사례를 공유합니다. 이 변경을 통해 진정한 의미의 멱등성을 달성하고, 호출자가 "같은 요청"을 명확히 정의할 수 있게 되었습니다.

---

## 문제: 멱등성 키가 멱등성을 보장하지 못하는 아이러니

### 기존 구현의 한계

Giftify 결제 시스템에서는 `PaymentHistory` 테이블에 결제 이벤트(PAID, CANCELED, REFUNDED 등)를 기록합니다. 각 이벤트는 중복 방지를 위해 `idempotencyKey`라는 필드를 가지고 있었으나, 실제로는 매번 UUID를 생성하여 추가하는 방식이었습니다.

```java
// 기존 PaymentHistoryKeyGenerator
public static String generate(String paymentKey, PaymentEventType eventType) {
    return paymentKey + "-" + eventType.name() + "-" + UUID.randomUUID();
}

// 생성 예시
// "order-12345-pay-PAID-a1b2c3d4..."
// "order-12345-pay-PAID-e5f6g7h8..."  (재시도 시 다른 UUID!)
```

**문제 발생 시나리오:**

```
[T1] PG 웹훅 수신 → markAsPaid() → historyKey: "...-PAID-abc123"
[T2] DB 저장 직전 서버 크래시
[T3] PG 웹훅 재전송 → markAsPaid() → historyKey: "...-PAID-xyz789"
```

결과: PaymentHistory 테이블에 동일한 이벤트가 2번 기록됨

### 근본 원인 분석

UUID는 **추적(Tracking)** 에는 훌륭하지만, **중복 방지(Deduplication)** 에는 부적합합니다. 멱등성(Idempotency)의 정의는 "동일한 요청을 여러 번 처리해도 결과가 한 번 처리한 것과 같아야 한다"는 것인데, UUID는 매 호출마다 새로운 값을 생성하므로 이 정의를 만족하지 못합니다.

---

## 해결책 탐색

4가지 대안을 검토했습니다:

| 방안 | 예시 | 장점 | 단점 |
|-----|------|-----|-----|
| A. eventType만 사용 | `order-12345-PAID` | 단순함 | 다회성 이벤트 처리 불가 |
| B. requestId 제공 | `order-12345-PAID-toss-evt-123` | 진정한 멱등성 | API 변경 필요 |
| C. 타임스탬프 | `order-12345-PAID-20260125153022` | 별도 ID 불필요 | 경계값 문제 |
| D. 시퀀스 번호 | `order-12345-PAID-1` | 자동 증가 | 동시성 이슈 |

**선택: B. 호출자 제공 requestId**

선택 근거:
1. "같은 요청"을 정의할 수 있는 것은 호출자뿐
2. PG사, 스케줄러 등 대부분의 외부 시스템이 이미 고유 ID를 제공
3. 도메인은 키 생성만, 요청 식별은 호출자 책임 (명확한 책임 분리)
4. 새 이벤트 타입 추가 시에도 코드 변경 불필요

---

## 구현 상세

### 1. PaymentHistoryKeyGenerator 개선

```java
public final class PaymentHistoryKeyGenerator {

    private PaymentHistoryKeyGenerator() {}

    public static String generate(
        String paymentIdempotencyKey,
        PaymentEventType eventType,
        String requestId  // 새로 추가
    ) {
        Objects.requireNonNull(requestId, "requestId는 필수입니다");
        return paymentIdempotencyKey + "-" + eventType.name() + "-" + requestId;
    }
}
```

**키 형식 변화:**

```
[AS-IS] order-12345-pay-PAID-Ks8dF2xLQm-v7N3pRtYw_A
                             ^^^^^^^^^^^^^^^^^^^^^^^^
                             랜덤 UUID (재시도 시 변경)

[TO-BE] order-12345-pay-PAID-toss-evt-abc123
                             ^^^^^^^^^^^^^^^^
                             호출자 제공 ID (재시도 시 동일)
```

### 2. Payment 도메인 메서드 변경

모든 상태 변경 메서드에 `requestId` 파라미터 추가:

```java
public class Payment extends BaseDomainModel {

    public PaymentHistory markAsPaid(
        String paymentKey,
        String approveCode,
        LocalDateTime paidAt,
        String requestId  // 추가
    ) {
        if (!PaymentEventType.PAID.canApply(this.status)) {
            throw new PaymentException(NOT_PAYABLE);
        }

        String historyKey = PaymentHistoryKeyGenerator.generate(
            this.idempotencyKey,
            PaymentEventType.PAID,
            requestId
        );

        // PaymentHistory 생성 및 이벤트 발행...
    }
}
```

### 3. 호출자별 requestId 가이드

| 호출 출처 | requestId 예시 | 설명 |
|----------|---------------|------|
| PG 웹훅 | `event.getEventId()` | Toss/Stripe 등 PG가 제공 |
| API 요청 | `header("X-Request-Id")` | 클라이언트 생성 UUID |
| 스케줄러 | `jobId + "-" + paymentId` | Job 실행 ID 조합 |
| 이벤트 컨슈머 | `event.getEventId()` | 이벤트 발행자 제공 |

**실제 사용 예시 (PG 웹훅):**

```java
@EventListener
public void handlePaymentApproved(TossWebhookEvent event) {
    Payment payment = paymentRepository.findByPaymentKey(event.getPaymentKey())
        .orElseThrow();

    payment.markAsPaid(
        event.getPaymentKey(),
        event.getApproveCode(),
        event.getApprovedAt(),
        event.getEventId()  // Toss가 제공하는 웹훅 이벤트 ID
    );

    paymentRepository.save(payment);
}
```

---

## 멱등성 레이어 아키텍처

결제 시스템에는 2단계 멱등성 레이어가 존재합니다:

```
┌─────────────────────────────────────────────────────────┐
│ Layer 1: Payment 생성 멱등성                             │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ Key: "order-12345-pay"                              │ │
│ │ 목적: 같은 주문에 대해 결제 1개만 생성               │ │
│ │ 제공자: Order BC / 클라이언트                        │ │
│ └─────────────────────────────────────────────────────┘ │
│                        ↓                                │
│ Layer 2: PaymentHistory 이벤트 멱등성                    │
│ ┌─────────────────────────────────────────────────────┐ │
│ │ Key: "order-12345-pay-PAID-toss-evt-abc123"         │ │
│ │       ~~~~~~~~~~~~~~~~  ~~~~  ~~~~~~~~~~~~~~~~~     │ │
│ │       Payment 식별     이벤트  요청 식별             │ │
│ │                        타입   (호출자 제공)          │ │
│ │ 목적: 같은 요청에 대해 이벤트 1개만 기록             │ │
│ └─────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────┘
```

**Layer 1**은 비즈니스 규칙("주문당 결제 1개")을, **Layer 2**는 기술적 중복 방지를 담당합니다.

---

## DB 제약 조건으로 멱등성 강화

애플리케이션 레벨 검증만으로는 부족합니다. 최후의 방어선으로 DB UNIQUE 제약을 추가했습니다:

```sql
CREATE TABLE payment_history (
    id              BIGSERIAL PRIMARY KEY,
    payment_id      BIGINT NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    event_type      VARCHAR(50) NOT NULL,
    occurred_at     TIMESTAMP NOT NULL,
    metadata        TEXT,

    CONSTRAINT uk_payment_history_idempotency_key
        UNIQUE (idempotency_key)
);
```

이제 동일한 `idempotencyKey`로 2번 INSERT 시도하면 DB가 거부합니다:

```
org.postgresql.util.PSQLException:
  duplicate key value violates unique constraint
  "uk_payment_history_idempotency_key"
```

---

## 테스트 전략

### 1. 단위 테스트: PaymentHistoryKeyGeneratorTest

```java
@Test
void 동일_입력_동일_키_생성() {
    String key1 = generate("order-123", PAID, "toss-evt-001");
    String key2 = generate("order-123", PAID, "toss-evt-001");

    assertThat(key1).isEqualTo(key2)
        .isEqualTo("order-123-PAID-toss-evt-001");
}

@Test
void requestId_null_시_예외_발생() {
    assertThatThrownBy(() ->
        generate("order-123", PAID, null)
    ).isInstanceOf(NullPointerException.class)
      .hasMessage("requestId는 필수입니다");
}
```

### 2. 통합 테스트: PG 웹훅 재시도 시나리오

```java
@Test
void PG_웹훅_재시도_시_중복_이벤트_방지() {
    // given
    TossWebhookEvent event = new TossWebhookEvent(
        "toss-evt-001",  // eventId
        "pay_key_123",
        "approve_code_456",
        LocalDateTime.now()
    );

    // when: 1차 처리
    paymentEventHandler.handle(event);

    // then: PaymentHistory 1개 생성
    List<PaymentHistory> histories = historyRepository.findAll();
    assertThat(histories).hasSize(1);

    // when: 2차 재시도 (동일 eventId)
    paymentEventHandler.handle(event);

    // then: 여전히 PaymentHistory 1개 (중복 방지)
    histories = historyRepository.findAll();
    assertThat(histories).hasSize(1);
}
```

---

## 마무리

### 달성한 것

1. **진정한 멱등성**: 동일 요청 → 동일 키 → DB UNIQUE 제약으로 완전한 중복 방지
2. **명확한 책임 분리**: 호출자가 "같은 요청" 정의, 도메인은 키 생성만
3. **확장 가능한 설계**: 새 이벤트 타입 추가 시에도 변경 불필요
4. **외부 시스템 호환**: PG, 스케줄러, 이벤트 등 대부분이 이미 ID 제공

### 교훈

- **멱등성 키는 "키 이름"이 아니라 "결정적 생성 로직"으로 의미를 가진다**
- UUID는 식별자로는 훌륭하지만, 멱등성 보장 용도로는 부적합
- 호출자가 요청의 동일성을 정의할 수 있어야 진정한 멱등성 달성 가능
- DB 제약 조건은 애플리케이션 로직의 최후 방어선

### 후속 작업

1. 기존 PaymentHistory 데이터 마이그레이션 (UNIQUE 제약 추가 전)
2. Repository에 `saveOrIgnore` 메서드 구현 (중복 시 기존 레코드 반환)
3. 모니터링 대시보드에 멱등성 키 충돌 메트릭 추가

---

## 참고자료

- [Stripe Idempotency Guide](https://stripe.com/docs/api/idempotent_requests)
- [Toss Payments 웹훅 문서](https://docs.tosspayments.com/guides/webhook)
- [RFC 7231 - HTTP Idempotency](https://tools.ietf.org/html/rfc7231#section-4.2.2)
- [Martin Fowler - Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html)

---

**작성:** 2026년 2월 27일
**프로젝트:** Giftify Backend
**기술 스택:** Java 21, Spring Boot 3, PostgreSQL, Hexagonal Architecture
