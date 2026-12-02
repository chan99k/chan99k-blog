---
title: "멱등성 보장 - 중복 요청 응답 전략 3가지 비교"
summary: "API 설계에서 멱등성(Idempotency)은 \"같은 요청을 여러 번 보내도 결과가 동일해야 한다\"는 원칙입니다. 네트워크 재시도, 사용자의 중복 클릭, 타임아웃 후 재전송 등 다양한 이유로 같은 요청이 여러 번 도착할 수 있습니다."
publishedAt: 2026-02-27
category: backend
tags: ["giftify", "idempotency", "api-design", "distributed-systems", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-31-idempotency-response-strategies.md"
---
## 들어가며

API 설계에서 멱등성(Idempotency)은 "같은 요청을 여러 번 보내도 결과가 동일해야 한다"는 원칙입니다. 네트워크 재시도, 사용자의 중복 클릭, 타임아웃 후 재전송 등 다양한 이유로 같은 요청이 여러 번 도착할 수 있습니다.

멱등성 키로 중복 요청을 감지했다면, 어떤 응답을 반환해야 할까요? 이 글에서는 세 가지 전략을 비교하고, Giftify 프로젝트에서 선택한 접근 방식을 소개합니다.

## 문제 정의

```
시간 ──────────────────────────────────▶

요청1: [주문 생성] → 응답1
요청2: [같은 키로 재요청] → 응답2는?
```

두 번째 요청에 대한 응답은 무엇이어야 할까요?

## 전략 A: 기존 리소스 재조회 후 반환

### 원리

```
┌────────────────────────────────────────────────────┐
│ idempotency_keys 테이블                             │
├────────────────────────────────────────────────────┤
│ member_id | idempotency_key | order_id            │
│ 100       | uuid-abc-123    | 501                 │
└────────────────────────────────────────────────────┘

첫 번째 요청:
1. 키 조회 → 없음
2. 주문 생성 (id=501)
3. (100, uuid-abc-123, 501) 저장
4. 주문 정보 응답

두 번째 요청:
1. 키 조회 → 있음! order_id=501
2. 주문 재조회 (SELECT * FROM orders WHERE id=501)
3. 주문 정보 응답 (현재 상태)
```

### 구현

```java
@Transactional
public OrderResponse createOrder(String idempotencyKey, Long memberId,
                                  CreateOrderRequest request) {
    // 1. 멱등성 키 확인
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKey(memberId, idempotencyKey);

    if (existing.isPresent()) {
        // 2. 기존 주문 재조회
        Order order = orderRepository.findById(existing.get().getOrderId())
            .orElseThrow(() -> new OrderNotFoundException());
        return OrderResponse.from(order);
    }

    // 3. 신규 주문 생성
    Order order = Order.create(buyerId, request.getItems(), request.getPaymentMethod());
    orderRepository.save(order);

    // 4. 멱등성 키 저장
    idempotencyRepository.save(
        new IdempotencyRecord(memberId, idempotencyKey, order.getId())
    );

    return OrderResponse.from(order);
}
```

### 장단점

**장점**:
- 클라이언트 코드 변경 불필요 (항상 같은 형태의 응답)
- 저장 비용 최소 (order_id만 저장, 8 bytes)
- 최신 상태 반환 (주문이 중간에 변경되었어도 현재 상태 제공)

**단점**:
- 두 번째 요청 시 DB 조회 1회 추가
- 주문이 삭제된 경우 처리 필요 (OrderNotFoundException)

## 전략 B: 409 Conflict 반환

### 원리

```
첫 번째 요청:
HTTP 201 Created
{ "orderId": 501, "status": "CREATED", "totalAmount": 50000 }

두 번째 요청:
HTTP 409 Conflict
{
  "error": "DUPLICATE_REQUEST",
  "message": "이미 처리된 요청입니다",
  "existingOrderId": 501
}

클라이언트:
if (response.status === 409) {
  const orderId = response.data.existingOrderId;
  const order = await api.get(`/orders/${orderId}`);  // 별도 조회
}
```

### 구현

```java
@Transactional
public ResponseEntity<?> createOrder(String idempotencyKey, Long memberId,
                                      CreateOrderRequest request) {
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKey(memberId, idempotencyKey);

    if (existing.isPresent()) {
        // 409 Conflict 반환
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .body(Map.of(
                "error", "DUPLICATE_REQUEST",
                "message", "이미 처리된 요청입니다",
                "existingOrderId", existing.get().getOrderId()
            ));
    }

    Order order = Order.create(...);
    orderRepository.save(order);
    idempotencyRepository.save(...);

    return ResponseEntity.status(HttpStatus.CREATED)
        .body(OrderResponse.from(order));
}
```

### 장단점

**장점**:
- 중복임을 명시적으로 알림 (클라이언트가 상황 인지)
- 서버 측 추가 조회 없음
- HTTP 표준 준수 (409 = 리소스 충돌)

**단점**:
- 클라이언트 코드 복잡 (409 처리 + 별도 GET 요청)
- 네트워크 왕복 1회 추가
- **진정한 멱등성 아님** (같은 요청에 다른 응답 코드)

## 전략 C: 응답 전체를 저장

### 원리

Stripe, Toss Payments 등 PG사들이 사용하는 방식입니다.

```
┌────────────────────────────────────────────────────┐
│ idempotency_keys 테이블                             │
├────────────────────────────────────────────────────┤
│ key          | status_code | response_body         │
│ uuid-abc-123 | 201         | {"orderId":501,...}   │
└────────────────────────────────────────────────────┘

첫 번째 요청:
1. 주문 생성
2. 응답 생성: { "orderId": 501, "status": "CREATED", ... }
3. 응답을 JSON으로 직렬화하여 저장
4. 응답 반환

두 번째 요청:
1. 키 조회 → 있음!
2. 저장된 response_body 그대로 반환
   (DB 추가 조회 없음)
```

### 구현

```java
@Transactional
public ResponseEntity<String> createOrder(String idempotencyKey, Long memberId,
                                           CreateOrderRequest request) {
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKey(memberId, idempotencyKey);

    if (existing.isPresent()) {
        // 저장된 응답 그대로 반환
        return ResponseEntity
            .status(existing.get().getStatusCode())
            .contentType(MediaType.APPLICATION_JSON)
            .body(existing.get().getResponseBody());
    }

    Order order = Order.create(...);
    orderRepository.save(order);

    OrderResponse response = OrderResponse.from(order);
    String responseJson = objectMapper.writeValueAsString(response);

    // 응답 전체 저장
    idempotencyRepository.save(new IdempotencyRecord(
        memberId,
        idempotencyKey,
        201,
        responseJson  // JSON 전체
    ));

    return ResponseEntity.status(HttpStatus.CREATED).body(responseJson);
}
```

### 장단점

**장점**:
- **완벽한 멱등성** (바이트 단위로 동일한 응답)
- 가장 빠름 (두 번째 요청 시 DB 조회 없음)
- 주문이 삭제/변경되어도 원본 응답 유지

**단점**:
- 저장 비용 증가 (수 KB)
- API 응답 형식 변경 시 호환성 문제
- 현재 상태가 아닌 생성 시점 상태 반환

## 비교 요약

| 항목 | A (재조회) | B (409) | C (응답 저장) |
|------|-----------|---------|---------------|
| 클라이언트 복잡도 | 낮음 | 높음 | 낮음 |
| 저장 비용 | 낮음 (8B) | 낮음 (8B) | 높음 (KB) |
| 두 번째 요청 속도 | 중간 (SELECT 1회) | 빠름 | 가장 빠름 |
| 진정한 멱등성 | O (현재 상태) | X | O (원본 상태) |
| 상태 변경 반영 | O | - | X |

## Giftify의 선택: 전략 A

Giftify 프로젝트는 **전략 A (재조회)** 를 채택했습니다.

### 선택 이유

1. **클라이언트 단순성**: 클라이언트는 중복 여부를 신경쓸 필요 없음
2. **비용 효율**: 멱등성 키마다 8 bytes만 저장 (order_id)
3. **최신 정보 제공**: 사용자에게 현재 주문 상태를 보여줌
4. **프로젝트 규모**: Giftify 초기 단계에서 추가 DB 조회는 수용 가능

### 실제 구현 패턴

실제 Giftify 코드베이스는 약간 다른 접근을 사용합니다:

```java
// Order 엔티티
@Entity
public class Order {
    @Id
    @GeneratedValue
    private Long id;

    @Column(unique = true)
    private String orderNumber;  // UUID, UNIQUE 제약

    // ...

    private static String generateOrderNumber() {
        return UUID.randomUUID().toString();
    }
}
```

별도의 idempotency_keys 테이블 대신, **Order.orderNumber의 UNIQUE 제약**을 활용합니다. UUID 충돌 확률은 실질적으로 0이므로, 동시 요청 처리보다는 비즈니스 고유 키로 작동합니다.

## 실전 가이드라인

### 전략 A를 선택해야 할 때

- 초기/중간 규모 서비스
- 리소스 상태가 자주 변경됨 (주문 상태, 결제 상태 등)
- 클라이언트 단순성이 중요

### 전략 B를 선택해야 할 때

- 클라이언트가 중복을 명시적으로 알아야 하는 경우
- 분석/로깅 목적 (중복 요청 빈도 추적)
- RESTful API 원칙을 엄격히 적용

### 전략 C를 선택해야 할 때

- 결제, 송금 등 정확한 재현이 중요한 경우
- 높은 트래픽 (두 번째 요청 시 DB 조회도 부담)
- API 버전 변경이 거의 없는 안정적인 시스템

## 멱등성 키 설계 팁

### 1. 키 형식

```
{prefix}:{resource_type}:{business_key}

예:
idempotency:order:create:uuid-abc-123
idempotency:payment:confirm:payment-key-xyz
```

### 2. 키 유효기간

```java
@Entity
public class IdempotencyRecord {
    private LocalDateTime expiresAt;  // 24시간 후

    public boolean isExpired() {
        return LocalDateTime.now().isAfter(expiresAt);
    }
}
```

### 3. 멤버 범위

```
UNIQUE (member_id, idempotency_key)  // 멤버별로 분리
```

같은 키라도 다른 멤버는 별개로 처리

## 마치며

멱등성 보장은 단순히 "중복 방지" 이상의 의미를 가집니다. 사용자 경험, 데이터 무결성, 시스템 신뢰성에 직접적인 영향을 미칩니다.

세 가지 전략 각각의 트레이드오프를 이해하고, 프로젝트의 특성에 맞는 선택을 하는 것이 중요합니다. Giftify는 초기 단계에서 단순성과 비용 효율을 위해 전략 A를 선택했지만, 트래픽이 증가하면 전략 C로 전환할 수 있도록 설계를 유연하게 유지하고 있습니다.

다음 글에서는 동시 요청 처리 전략(UNIQUE 제약, 비관적 락, Redis 분산 락 등)을 비교하겠습니다.

## 참고 자료

- Stripe API Idempotency: https://stripe.com/docs/api/idempotent_requests
- RFC 7231 - HTTP/1.1 Semantics (Safe Methods and Idempotency)
- 소스 코드: `bc/core/src/main/java/app/giftify/order/`
