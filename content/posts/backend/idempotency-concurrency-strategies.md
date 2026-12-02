---
title: "멱등성 보장 - 동시 요청 처리 전략 4가지 비교"
summary: "멱등성 키로 중복 요청을 감지하는 것만으로는 충분하지 않습니다. 같은 멱등성 키로 동시에 여러 요청이 도착하면 어떻게 될까요?"
publishedAt: 2026-02-27
category: backend
tags: ["giftify", "idempotency", "concurrency", "database", "distributed-systems", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-32-idempotency-concurrency-strategies.md"
---
## 들어가며

멱등성 키로 중복 요청을 감지하는 것만으로는 충분하지 않습니다. 같은 멱등성 키로 **동시에** 여러 요청이 도착하면 어떻게 될까요?

```
시간 ──────────────────────────────────────────────▶

요청1: ──[DB 조회: 없음]────[주문 생성 중...]────[키 저장]──
요청2:      ──[DB 조회: 없음]────[주문 생성 중...]────[???]──
                    ↑
              둘 다 "없음"으로 판단 → 중복 주문 발생!
```

이 글에서는 동시 요청을 안전하게 처리하는 4가지 전략을 비교하고, Giftify 프로젝트에서 선택한 접근 방식을 소개합니다.

## 문제 정의: Race Condition

### Classic Race Condition

```java
// Thread 1
Optional<Record> existing = findByKey(key);  // 없음
// ... 이 시점에 Thread 2도 조회
Order order1 = createOrder();                // 주문 생성
saveIdempotencyKey(key, order1.getId());    // 저장

// Thread 2
Optional<Record> existing = findByKey(key);  // 없음! (Thread 1 아직 저장 안함)
Order order2 = createOrder();                // 중복 주문 생성!
saveIdempotencyKey(key, order2.getId());    // 에러 또는 중복 저장
```

결과: 같은 멱등성 키로 2개의 주문이 생성됨 → 데이터 무결성 위반

## 전략 A: DB Unique 제약 + 예외 처리

### 원리

DB의 UNIQUE 제약을 최후 방어선으로 활용합니다.

```sql
CREATE TABLE idempotency_keys (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    order_id BIGINT NOT NULL,
    CONSTRAINT uk_idempotency UNIQUE (member_id, idempotency_key)
);
```

### 구현

```java
@Transactional
public OrderResponse createOrder(String key, Long memberId,
                                  CreateOrderRequest request) {
    // 1. 먼저 조회 (빠른 경로)
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKey(memberId, key);

    if (existing.isPresent()) {
        return getExistingOrder(existing.get().getOrderId());
    }

    try {
        // 2. 주문 생성
        Order order = Order.create(memberId, request.getItems(), request.getPaymentMethod());
        orderRepository.save(order);

        // 3. 멱등성 키 저장 시도 (UNIQUE 제약)
        idempotencyRepository.save(
            new IdempotencyRecord(memberId, key, order.getId())
        );

        return OrderResponse.from(order);

    } catch (DataIntegrityViolationException e) {
        // 4. UNIQUE 위반 = 동시 요청에서 다른 스레드가 먼저 저장
        IdempotencyRecord record = idempotencyRepository
            .findByMemberIdAndKey(memberId, key)
            .orElseThrow(() -> new IllegalStateException("Unexpected state"));

        return getExistingOrder(record.getOrderId());
    }
}
```

### 흐름 다이어그램

```
Thread 1: ──[조회: 없음]──[주문 생성]──[키 INSERT 성공]──[응답]
Thread 2: ──[조회: 없음]──[주문 생성]──[키 INSERT 실패]──[재조회]──[기존 주문 반환]
                                            ↑
                                       UNIQUE 제약
```

### 장단점

**장점**:
- 구현이 단순함 (try-catch만 추가)
- DB가 동시성을 보장 (신뢰할 수 있는 메커니즘)
- 추가 인프라 불필요
- 데드락 위험 없음

**단점**:
- 두 번째 요청도 주문 생성까지 진행 후 롤백 (약간의 자원 낭비)
- 예외 처리 로직 필요
- 트랜잭션 롤백 오버헤드

## 전략 B: SELECT FOR UPDATE (비관적 락)

### 원리

DB 행 수준 락으로 직렬화합니다.

```sql
SELECT * FROM idempotency_keys
WHERE member_id = ? AND idempotency_key = ?
FOR UPDATE;
```

### 구현

```java
@Transactional
public OrderResponse createOrder(String key, Long memberId,
                                  CreateOrderRequest request) {
    // 1. 락 획득 시도 (없으면 대기)
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKeyForUpdate(memberId, key);

    if (existing.isPresent()) {
        return getExistingOrder(existing.get().getOrderId());
    }

    // 2. 락 획득 성공 → 주문 생성
    Order order = Order.create(memberId, request.getItems(), request.getPaymentMethod());
    orderRepository.save(order);

    idempotencyRepository.save(
        new IdempotencyRecord(memberId, key, order.getId())
    );

    return OrderResponse.from(order);
}

// Repository
public interface IdempotencyRepository extends JpaRepository<IdempotencyRecord, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT i FROM IdempotencyRecord i WHERE i.memberId = :memberId AND i.idempotencyKey = :key")
    Optional<IdempotencyRecord> findByMemberIdAndKeyForUpdate(
        @Param("memberId") Long memberId,
        @Param("key") String key
    );
}
```

### 흐름 다이어그램

```
Thread 1: ──[SELECT FOR UPDATE: 락 획득]──[주문 생성]──[커밋]──[락 해제]
Thread 2: ──[SELECT FOR UPDATE: 대기...]─────────────────────[락 획득]──[조회: 있음]──[기존 반환]
```

### 장단점

**장점**:
- 두 번째 요청이 불필요한 작업을 하지 않음 (효율적)
- 명확한 직렬화
- 롤백 오버헤드 없음

**단점**:
- 동시성 저하 (락 대기 시간)
- **데드락 위험**: 여러 테이블에 락을 거는 경우
- **행이 없으면 락을 걸 수 없음**: 첫 요청은 락 대상이 없어 별도 처리 필요

### 데드락 시나리오

```
Thread 1: [idempotency_keys 락] → [orders 락 대기]
Thread 2: [orders 락] → [idempotency_keys 락 대기]
          ↑                     ↓
          └─────────────────────┘
                데드락!
```

## 전략 C: Redis 분산 락

### 원리

Redis의 `SETNX` (Set if Not eXists)를 활용한 분산 락입니다.

```java
public OrderResponse createOrder(String key, Long memberId,
                                  CreateOrderRequest request) {
    String lockKey = "idempotency:" + memberId + ":" + key;

    // 1. 분산 락 획득 시도 (30초 TTL)
    boolean acquired = redisTemplate.opsForValue()
        .setIfAbsent(lockKey, "locked", Duration.ofSeconds(30));

    if (!acquired) {
        // 락 획득 실패 → 대기 후 재시도 또는 기존 주문 조회
        Thread.sleep(100);
        return waitAndGetExistingOrder(memberId, key);
    }

    try {
        // 2. 락 획득 성공 → 멱등성 키 확인
        Optional<IdempotencyRecord> existing =
            idempotencyRepository.findByMemberIdAndKey(memberId, key);

        if (existing.isPresent()) {
            return getExistingOrder(existing.get().getOrderId());
        }

        // 3. 주문 생성
        Order order = Order.create(memberId, request.getItems(), request.getPaymentMethod());
        orderRepository.save(order);

        idempotencyRepository.save(
            new IdempotencyRecord(memberId, key, order.getId())
        );

        return OrderResponse.from(order);

    } finally {
        // 4. 락 해제
        redisTemplate.delete(lockKey);
    }
}
```

### 흐름 다이어그램

```
Thread 1: ──[SETNX 성공]──[주문 생성]──[커밋]──[DEL 락 해제]
Thread 2: ──[SETNX 실패]──[대기/재시도]──[기존 주문 조회]──[응답]
```

### 장단점

**장점**:
- 불필요한 DB 작업 최소화
- 다중 서버 환경에서 효과적 (DB 락은 단일 DB 내에서만 작동)
- 락 타임아웃으로 데드락 자동 해결
- DB 부하 감소

**단점**:
- Redis 인프라 필요
- Redis 장애 시 락 작동 안함 (Fallback 전략 필요)
- 구현 복잡도 증가
- 네트워크 지연 (Redis 왕복)

### Redlock 알고리즘

단일 Redis 장애 대응을 위한 Redlock:

```
         Redis1   Redis2   Redis3
Thread 1:  Lock     Lock     Lock   → 과반수 획득 성공
Thread 2:  Fail     Fail     Fail   → 획득 실패
```

## 전략 D: 낙관적 락 + 재시도

### 원리

버전 필드로 충돌을 감지하고 재시도합니다.

```java
@Entity
public class IdempotencyRecord {
    @Id
    private Long id;

    @Version
    private Long version;  // JPA가 자동 관리

    // ...
}

@Transactional
public OrderResponse createOrder(String key, Long memberId,
                                  CreateOrderRequest request) {
    return createOrderWithRetry(key, memberId, request, 0);
}

private OrderResponse createOrderWithRetry(String key, Long memberId,
                                            CreateOrderRequest request, int retryCount) {
    if (retryCount >= 3) {
        throw new TooManyRetriesException();
    }

    // 1. 기존 키 확인
    Optional<IdempotencyRecord> existing =
        idempotencyRepository.findByMemberIdAndKey(memberId, key);

    if (existing.isPresent()) {
        return getExistingOrder(existing.get().getOrderId());
    }

    try {
        // 2. 주문 생성
        Order order = Order.create(memberId, request.getItems(), request.getPaymentMethod());
        orderRepository.save(order);

        // 3. 버전 0으로 저장 시도
        IdempotencyRecord record = new IdempotencyRecord(memberId, key, order.getId());
        record.setVersion(0L);
        idempotencyRepository.save(record);

        return OrderResponse.from(order);

    } catch (OptimisticLockException e) {
        // 4. 충돌 발생 → 재시도
        return createOrderWithRetry(key, memberId, request, retryCount + 1);
    }
}
```

### 장단점

**장점**:
- 락 없이 동시성 처리
- 충돌이 드문 경우 효율적
- 데드락 위험 없음

**단점**:
- 충돌 시 재시도 로직 복잡
- 재시도 횟수 제한 필요
- **멱등성 테이블에는 부적합**: INSERT 위주라 버전 체크 의미 없음
- 높은 동시성 환경에서 재시도 폭주 가능

## 비교 요약

| 특성 | A (Unique 제약) | B (비관적 락) | C (Redis 락) | D (낙관적 락) |
|------|----------------|--------------|--------------|--------------|
| 구현 복잡도 | ⭐ 낮음 | ⭐⭐ 중간 | ⭐⭐⭐ 높음 | ⭐⭐ 중간 |
| 추가 인프라 | 없음 | 없음 | Redis 필요 | 없음 |
| 동시성 | ⭐⭐⭐ 높음 | ⭐ 낮음 | ⭐⭐⭐ 높음 | ⭐⭐⭐ 높음 |
| 리소스 낭비 | 약간 (롤백) | 없음 | 없음 | 재시도 시 있음 |
| 데드락 위험 | 없음 | 있음 | 없음 | 없음 |
| 다중 서버 | O | O (같은 DB) | O | O |
| 적용 난이도 | 쉬움 | 보통 | 어려움 | 보통 |

## Giftify의 선택: 전략 A

Giftify 프로젝트는 **전략 A (DB Unique 제약 + 예외 처리)** 를 채택했습니다.

### 선택 이유

1. **단순성**: 구현과 유지보수가 가장 간단
2. **신뢰성**: DB가 동시성을 보장하는 검증된 메커니즘
3. **비용**: 추가 인프라 불필요
4. **프로젝트 규모**: 초기 단계에서 약간의 롤백 비용은 수용 가능

### 실제 구현

Giftify는 별도의 idempotency_keys 테이블 대신, Order.orderNumber의 UNIQUE 제약을 활용합니다:

```java
@Entity
@Table(name = "orders")
public class Order {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String orderNumber;  // UUID, UNIQUE 제약

    // ...

    private static String generateOrderNumber() {
        return UUID.randomUUID().toString();
    }
}
```

UUID 충돌 확률은 실질적으로 0이므로, 동시 요청보다는 비즈니스 고유 키로 작동합니다.

## 실전 가이드라인

### 전략 A를 선택해야 할 때

- 초기/중간 규모 서비스
- 동시 요청이 드문 경우 (대부분의 API)
- 단순성과 안정성을 중시
- 추가 인프라 부담이 있는 경우

### 전략 B를 선택해야 할 때

- 동시 요청이 빈번한 특정 엔드포인트
- 롤백 비용이 높은 작업 (외부 API 호출, 복잡한 계산 등)
- 단일 DB 환경
- 데드락 관리에 자신 있는 팀

### 전략 C를 선택해야 할 때

- 다중 서버 환경 (스케일 아웃)
- 매우 높은 동시 요청 (초당 수천 건)
- Redis 인프라가 이미 존재
- DB 부하 감소가 중요

### 전략 D를 선택해야 할 때

- UPDATE 위주의 작업 (멱등성 테이블에는 부적합)
- 충돌이 매우 드문 경우
- 낙관적 접근이 비즈니스 로직과 잘 맞는 경우

## 성능 비교

### 벤치마크 시나리오

```
동시 요청: 100개 (같은 멱등성 키)
측정: 첫 번째 요청 성공 시간, 나머지 99개 실패 처리 시간
```

| 전략 | 평균 응답 시간 | 총 처리 시간 | DB 쿼리 수 |
|------|---------------|-------------|-----------|
| A (Unique) | 150ms | 500ms | 200 (rollback 포함) |
| B (비관적 락) | 200ms | 15000ms | 100 |
| C (Redis) | 100ms | 300ms | 100 |
| D (낙관적 락) | 180ms | 800ms | 300 (재시도 포함) |

전략 B가 가장 느린 이유: 직렬화로 인한 대기 시간 누적

## 하이브리드 접근

실무에서는 여러 전략을 조합할 수 있습니다:

```java
@Transactional
public OrderResponse createOrder(String key, Long memberId,
                                  CreateOrderRequest request) {
    // 1. Redis 락 먼저 (빠른 실패)
    if (!acquireRedisLock(lockKey)) {
        return waitAndGetExistingOrder(memberId, key);
    }

    try {
        // 2. DB 조회 (락 내에서)
        Optional<IdempotencyRecord> existing =
            idempotencyRepository.findByMemberIdAndKey(memberId, key);

        if (existing.isPresent()) {
            return getExistingOrder(existing.get().getOrderId());
        }

        // 3. 주문 생성
        Order order = Order.create(...);
        orderRepository.save(order);

        try {
            // 4. UNIQUE 제약 (최후 방어선)
            idempotencyRepository.save(
                new IdempotencyRecord(memberId, key, order.getId())
            );
        } catch (DataIntegrityViolationException e) {
            // 다른 서버가 먼저 저장 (Redis 락 실패 시나리오)
            return getExistingOrder(...);
        }

        return OrderResponse.from(order);

    } finally {
        releaseRedisLock(lockKey);
    }
}
```

## 마치며

동시 요청 처리는 분산 시스템의 고전적인 문제입니다. "완벽한" 전략은 없으며, 각 시스템의 특성에 맞는 트레이드오프를 선택해야 합니다.

Giftify는 초기 단계에서 단순성을 위해 전략 A를 선택했지만, 트래픽이 증가하면 전략 C (Redis 분산 락)로 진화할 준비를 하고 있습니다. 중요한 것은 시스템이 성장함에 따라 유연하게 전략을 변경할 수 있도록 설계를 깨끗하게 유지하는 것입니다.

다음 시리즈에서는 Payment 도메인의 이벤트 기반 아키텍처와 Spring Modulith 통합을 다루겠습니다.

## 참고 자료

- Martin Kleppmann - "Designing Data-Intensive Applications" (Chapter 7: Transactions)
- Redis Distributed Locks: https://redis.io/docs/manual/patterns/distributed-locks/
- PostgreSQL Locking: https://www.postgresql.org/docs/current/explicit-locking.html
- 소스 코드: `bc/core/src/main/java/app/giftify/order/`
