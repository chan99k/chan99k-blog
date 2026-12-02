---
title: "내부 API에서 ResponseEntity가 정말 필요한가? 코드 리뷰로 배운 설계 원칙"
summary: "정산(Settlement) BC에서 결제(Payment) BC의 주문별 금액을 일괄 조회하는 내부 API를 구현했다:"
publishedAt: 2026-02-27
category: backend
tags: ["spring", "rest-api", "code-review", "internal-api", "responseentity", "microservices", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-36-internal-api-response-design.md"
---
## 배경: 코드 리뷰에서 시작된 질문

정산(Settlement) BC에서 결제(Payment) BC의 주문별 금액을 일괄 조회하는 내부 API를 구현했다:

```java
@PostMapping("/bulk-amounts")
public ResponseEntity<Map<Long, Money>> getBulkAmounts(
    @RequestBody List<Long> orderIds
) {
    Map<Long, Money> amounts = bulkPaymentAmountUseCase.getBulkAmounts(orderIds);
    return ResponseEntity.ok(amounts);
}
```

코드 리뷰에서 이런 질문을 받았다:

> "데이터가 잘 넘어왔을 경우 이미 성공이라고 판단 가능하고,
> 실패 시 예외가 던져지기 때문에 정산 쪽에서 자동으로 재시도를 수행합니다.
> 이처럼 정산 쪽에서는 응답 엔티티로 성공/실패를 판단하는 로직이 없음에도
> ResponseEntity로 감싼 이유가 궁금합니다!"

이 질문을 계기로 `ResponseEntity`의 실질적 가치와 설계 선택의 근거를 깊이 탐구하게 되었다.

## ResponseEntity의 진짜 역할

### Spring MVC의 기본 동작

```java
// ResponseEntity 없이
@GetMapping("/orders")
public List<Order> getOrders() {
    return orderService.getOrders();
}
```

Spring MVC는 객체를 직접 반환하면 자동으로:
- HTTP 상태 코드: **200 OK**
- Content-Type: **application/json**
- 응답 본문: 객체를 JSON으로 직렬화

즉, `ResponseEntity` 없이도 정상 동작한다!

### ResponseEntity가 필요한 경우

```java
// 200 vs 404 분기
@GetMapping("/{id}")
public ResponseEntity<Order> getOrder(@PathVariable Long id) {
    return orderRepository.findById(id)
        .map(ResponseEntity::ok)          // 200 OK
        .orElse(ResponseEntity.notFound().build());  // 404 Not Found
}

// 커스텀 헤더 추가
@PostMapping
public ResponseEntity<Order> createOrder(@RequestBody OrderRequest request) {
    Order order = orderService.create(request);
    return ResponseEntity
        .status(HttpStatus.CREATED)       // 201 Created
        .header("Location", "/orders/" + order.getId())
        .body(order);
}
```

**핵심:** HTTP 상태 코드나 헤더를 **직접 제어**할 필요가 있을 때만 `ResponseEntity`가 실질적 가치를 제공한다.

## 내부 API의 3가지 엔드포인트 비교

```java
@RestController
@RequestMapping("/api/internal/payments")
@InternalApiOnly
public class InternalPaymentController {

    // Case 1: 200/404 분기 필요 → ResponseEntity 필수
    @GetMapping("/{paymentId}")
    public ResponseEntity<PaymentInfoResponse> getById(@PathVariable Long paymentId) {
        return internalPaymentQueryUseCase.findById(paymentId)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }

    // Case 2: 200/404 분기 필요 → ResponseEntity 필수
    @GetMapping("/by-order-number/{orderNumber}")
    public ResponseEntity<PaymentInfoResponse> getByOrderNumber(@PathVariable String orderNumber) {
        return internalPaymentQueryUseCase.findByOrderNumber(orderNumber)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }

    // Case 3: 항상 200 → ResponseEntity 불필요
    @PostMapping("/bulk-amounts")
    public Map<Long, Money> getBulkAmounts(@RequestBody List<Long> orderIds) {
        return bulkPaymentAmountUseCase.getBulkAmounts(orderIds);  // ResponseEntity 제거
    }
}
```

**분석:**
- Case 1, 2: `Optional` 결과에 따라 200/404 분기 → `ResponseEntity` 필수
- Case 3: 항상 200 반환, 실패 시 예외 → `ResponseEntity` 불필요

## 그렇다면 일관성은?

"같은 컨트롤러의 메서드들이 `ResponseEntity`를 반환하고 있어서 맞췄다"는 답변도 합리적이다. 하지만 **왜 일관성이 중요한지**를 함께 설명하면 더 좋다:

### 트레이드오프 비교

```
+---------------------------+---------------------------+---------------------+
| 선택                      | 장점                      | 단점                |
+---------------------------+---------------------------+---------------------+
| ResponseEntity<Map> 유지  | 컨트롤러 반환 타입 통일   | 불필요한 래핑        |
|                           | 가독성 일관성             | 의도 불명확          |
+---------------------------+---------------------------+---------------------+
| Map 직접 반환             | 의도 명확 (항상 200)      | 반환 타입 혼재       |
|                           | 불필요한 래핑 제거        | 일관성 저하          |
+---------------------------+---------------------------+---------------------+
```

**결론:** 어느 쪽이든 **근거가 명확하면** 둘 다 합격. "일관성" 또는 "의도 명확성" 중 하나를 선택.

## 마이크로서비스 분리 시 영향?

현재는 Spring Modulith로 같은 JVM 내 in-process 호출:

```
Settlement BC ──(메서드 호출)──> InternalPaymentController
```

향후 마이크로서비스로 분리하면 HTTP 통신:

```
Settlement 서버                    Payment 서버
──────────────                    ──────────────
HTTP Client          POST /bulk-amounts         InternalPaymentController
                     ──────────────>                    |
                                                        ├─ 성공 → 200 + JSON
                                                        └─ 예외 → GlobalExceptionHandler
                                                                    ├─ BusinessException → 400
                                                                    └─ RuntimeException → 500
                     <──────────────
                     HTTP 응답 (status + body)

```

**핵심:** `GlobalExceptionHandler`가 예외를 HTTP 상태 코드로 변환하므로, 서버의 반환 타입(`ResponseEntity<T>` vs `T`)과 무관하게 동작한다.

### 클라이언트 에러 처리

```java
// Settlement 서버 (HTTP Client)
@HttpExchange("/api/internal/payments")
public interface PaymentClient {

    @Retryable(value = BusinessException.class, maxAttempts = 3)
    @PostExchange("/bulk-amounts")
    Map<Long, Money> getTotalAmounts(@RequestBody List<Long> orderIds);
    // ↑ Map 직접 반환 → 4xx/5xx 발생 시 예외 → @Retryable 트리거
}
```

**동작:**
- 200 응답 → Map 파싱 성공
- 400/500 응답 → `HttpClientErrorException` 발생 → `@Retryable` 재시도

**만약 ResponseEntity로 받으면?**

```java
@PostExchange("/bulk-amounts")
ResponseEntity<Map<Long, Money>> getTotalAmounts(@RequestBody List<Long> orderIds);
// ↑ 4xx/5xx 발생 시 예외 없음 → ResponseEntity(4xx/5xx, ...) 반환
//   → @Retryable 트리거 안 됨!
```

`ResponseEntity`로 받으면 비정상 응답도 예외 없이 전달되므로, 상태 코드를 직접 확인하는 코드가 필요:

```java
ResponseEntity<Map<Long, Money>> response = paymentClient.getTotalAmounts(orderIds);
if (response.getStatusCode().is5xxServerError()) {
    throw new InfraException(...);  // 수동으로 예외 던져야 재시도
}
```

## 부분 실패 처리: 207 Multi-Status가 필요한가?

### 현재 구현

```java
public Map<Long, Money> getBulkAmounts(List<Long> orderIds) {
    List<Payment> payments = paymentRepository.findByOrderIdIn(orderIds);
    Map<Long, Money> result = new HashMap<>();

    for (Payment payment : payments) {
        try {
            Money netAmount = payment.getPaidAmount().minus(payment.getRefundedAmount());
            result.merge(payment.getOrderId(), netAmount, Money::plus);
        } catch (BusinessException e) {
            log.warn("[BulkPaymentQuery] orderId={}, error={}", payment.getOrderId(), e.getMessage());
            // 실패한 항목은 결과 Map에서 누락
        }
    }

    return result;  // 항상 200, 부분 실패는 Map 누락으로 표현
}
```

### Settlement의 Three-Way Match

```
요청한 orderIds: [1, 2, 3]
응답 Map:         {1: 10000, 3: 5000}  // 2번 누락

→ 2번 주문 불일치 감지 → 수동 확인 티켓 생성
```

### 207이 필요한 경우

207 Multi-Status는 **실패 원인별로 다른 행동**이 필요할 때만 의미가 있다:

```json
{
  "results": [
    { "orderId": 1, "status": 200, "amount": 10000 },
    { "orderId": 2, "status": 404, "reason": "결제 없음" },    ← 티켓 생성
    { "orderId": 3, "status": 500, "reason": "금액 계산 실패" }  ← 재시도
  ]
}
```

현재 Giftify는:
- Map에 없다 = 불일치
- 실패 원인 무관하게 수동 확인
- → 207 불필요 (YAGNI 원칙)

## 영향 범위 분석: ResponseEntity 제거 시

```
+------------------------------------------+----------+-----------------------------+
| 파일                                     | 영향     | 이유                        |
+------------------------------------------+----------+-----------------------------+
| InternalPaymentControllerTest            | 없음     | MockMvc HTTP 레벨 테스트    |
|                                          |          | (status().isOk + jsonPath)  |
| BulkPaymentAmountUseCase (인터페이스)     | 없음     | Map 반환 그대로             |
| BulkPaymentQueryService (구현체)         | 없음     | 변경 없음                   |
| PaymentClient (Settlement)               | 없음     | Map<Long, Money> 수신       |
+------------------------------------------+----------+-----------------------------+
```

**핵심:** 서버의 Java 반환 타입과 클라이언트의 Java 반환 타입은 **서로 무관**. HTTP 응답(상태 코드 + JSON body)만 동일하면 됨.

```
Payment Controller                  HTTP 전송                    PaymentClient
──────────────────                  ─────────                    ─────────────

Map<Long, Money>                                                Map<Long, Money>
     |                                                               ^
     v                                                               |
Spring MVC 변환                                              Spring HTTP Client 변환
     |                                                               |
     v                                                               |
200 OK + JSON body              ──── 네트워크 ────>          200 OK + JSON body
```

## 실전 적용: 판단 기준

### ResponseEntity 사용 체크리스트

```
□ HTTP 상태 코드 분기가 필요한가? (200/404, 200/201 등)
  → YES: ResponseEntity 사용
  → NO: 직접 반환 고려

□ 커스텀 헤더가 필요한가? (Location, ETag, Cache-Control 등)
  → YES: ResponseEntity 사용
  → NO: 직접 반환 고려

□ 같은 컨트롤러에 ResponseEntity 메서드가 있는가?
  → YES: 일관성 위해 ResponseEntity 유지 고려
  → NO: 직접 반환 권장

□ 내부 API인가, 외부 API인가?
  → 내부 API: 간단한 계약 (성공=데이터, 실패=예외)
  → 외부 API: 명확한 상태 코드 필요

□ 클라이언트가 @Retryable을 사용하는가?
  → YES: 직접 반환 (예외 기반 재시도)
  → NO: ResponseEntity로 상태 코드 확인
```

### 안티패턴

```java
// ❌ 나쁜 예: 항상 200인데 ResponseEntity 사용
@GetMapping
public ResponseEntity<List<Order>> getOrders() {
    return ResponseEntity.ok(orderService.getOrders());
    // 단순 래핑, 실질적 가치 없음
}

// ✅ 좋은 예: 직접 반환
@GetMapping
public List<Order> getOrders() {
    return orderService.getOrders();
    // 의도 명확, 불필요한 래핑 제거
}

// ✅ 좋은 예: 상태 코드 분기
@GetMapping("/{id}")
public ResponseEntity<Order> getOrder(@PathVariable Long id) {
    return orderRepository.findById(id)
        .map(ResponseEntity::ok)
        .orElse(ResponseEntity.notFound().build());
    // 200/404 분기 → ResponseEntity 필수
}
```

## 코드 리뷰 응답 템플릿

### 답변 1: 일관성 강조

> "같은 컨트롤러의 다른 엔드포인트들(`getById`, `getByOrderNumber`)이 `ResponseEntity`를 반환하고 있어서,
> 컨트롤러 레벨의 반환 타입 일관성을 위해 맞췄습니다.
> `getBulkAmounts`만 `Map`을 직접 반환하면 메서드 시그니처가 혼재되어
> 가독성이 떨어질 수 있다고 판단했습니다."

### 답변 2: 불필요한 래핑 제거

> "`getBulkAmounts`는 항상 200을 반환하고, 실패 시 예외를 던지므로
> `ResponseEntity`가 실질적 가치를 제공하지 않습니다.
> Spring MVC는 객체를 직접 반환해도 자동으로 200 OK + JSON 직렬화를 수행하므로,
> 불필요한 래핑을 제거하여 의도를 명확히 했습니다."

### 답변 3: 하이브리드 (리팩토링 제안)

> "현재는 일관성을 위해 `ResponseEntity`를 유지했지만,
> 사실 `getBulkAmounts`는 항상 200을 반환하므로 불필요한 래핑입니다.
> 향후 리팩토링 시 다음과 같이 분리하는 것을 제안합니다:
> - 200/404 분기: `ResponseEntity` 유지
> - 항상 200: 직접 반환"

## 교훈: 설계 선택의 근거

이 코드 리뷰를 통해 배운 것:

1. **"왜?"를 설명할 수 있어야 한다**
   - "일관성" vs "불필요한 래핑" 둘 다 유효한 근거
   - 중요한 것은 선택의 이유를 명확히 설명하는 것

2. **내부 API는 외부 API보다 단순하다**
   - 성공 = 데이터, 실패 = 예외
   - 복잡한 상태 코드 분기 불필요

3. **GlobalExceptionHandler는 마이크로서비스 분리 시에도 동작한다**
   - 각 서비스가 독립적인 ExceptionHandler 보유
   - 예외 → HTTP 상태 코드 변환은 자동

4. **클라이언트 에러 처리 방식이 설계를 결정한다**
   - `@Retryable` 사용: 직접 반환 (예외 기반)
   - 상태 코드별 분기: `ResponseEntity` 반환

5. **YAGNI 원칙**
   - 207 Multi-Status는 실패 원인별 다른 행동이 필요할 때만
   - "미래에 필요할 수 있다"는 충분한 근거가 아니다

## 결론

`ResponseEntity`는 도구일 뿐, 정답이 아니다. 중요한 것은:
- **언제** ResponseEntity가 실질적 가치를 제공하는지
- **왜** 특정 선택을 했는지 근거를 설명할 수 있는지
- **트레이드오프**를 이해하고 있는지

내부 API에서 `ResponseEntity`를 사용할지 말지는 기능적 차이보다 **코드 스타일 선택**에 가깝다. "일관성"이든 "불필요한 래핑 제거"든, 논리적 근거가 있으면 충분하다.

---

*이 글은 실제 코드 리뷰에서 받은 질문을 계기로 작성되었으며, Spring 내부 동작과 마이크로서비스 설계 원칙을 탐구한 결과를 담았습니다.*

## 참고 자료

- [Baeldung - Using Spring ResponseEntity](https://www.baeldung.com/spring-response-entity)
- [Dan Vega - Spring Response Entity](https://www.danvega.dev/blog/spring-response-entity)
- [Spring Docs - HTTP Interface](https://docs.spring.io/spring-framework/reference/integration/rest-clients.html#rest-http-interface)
- [MDN - 207 Multi-Status](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/207)
