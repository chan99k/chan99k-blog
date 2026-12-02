---
title: "비관적 락만으로는 부족하다 - SELECT FOR UPDATE와 CAS 패턴의 조합"
summary: "재고 관리 시스템을 구현하면서 SELECT FOR UPDATE만 사용했는데도 Lost Update가 발생하는 상황을 경험했습니다. 비관적 락이 \"최신 값을 읽는 것\"은 보장하지만 \"읽은 값을 사용하도록 강제\"하지는 않기 때문입니다. 상대적 연산(stock - 1)에서는 FOR UPDATE만으로 충분하지만, 절대적 세팅(stock = 30)에서는 CAS(Compare-And-Swap) 검증을 추가해야 동시성 안전성을 확보할 수 있습니다."
publishedAt: 2026-02-27
category: backend
tags: ["concurrency", "database", "lock", "pessimistic-lock", "cas", "lost-update", "spring-data-jpa", "spring"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-17-pessimistic-lock-vs-cas-concurrency.md"
---
## 요약

재고 관리 시스템을 구현하면서 `SELECT FOR UPDATE`만 사용했는데도 Lost Update가 발생하는 상황을 경험했습니다. 비관적 락이 "최신 값을 읽는 것"은 보장하지만 "읽은 값을 사용하도록 강제"하지는 않기 때문입니다. 상대적 연산(`stock - 1`)에서는 FOR UPDATE만으로 충분하지만, 절대적 세팅(`stock = 30`)에서는 CAS(Compare-And-Swap) 검증을 추가해야 동시성 안전성을 확보할 수 있습니다.

---

## 배경: 두 가지 재고 변경 경로

Giftify 프로젝트에서 상품 재고는 두 가지 경로로 변경됩니다:

1. **펀딩 수락 시 자동 차감** (시스템)
   → `stock = stock - 1` (상대적 연산)

2. **판매자가 직접 수정** (사용자)
   → `stock = 30` (절대적 세팅)

두 경로 모두 `SELECT FOR UPDATE`를 사용하는데, 코드 리뷰에서 이런 질문이 나왔습니다:

> "경로 1에는 CAS 검증이 없는데 경로 2에는 있네요. FOR UPDATE를 쓰면 동시성 문제가 해결되는 거 아닌가요?"

이 질문을 계기로 비관적 락과 CAS 패턴의 관계를 깊이 탐구하게 되었습니다.

---

## SELECT FOR UPDATE의 동작 원리

먼저 `SELECT FOR UPDATE`가 무엇을 보장하는지 정확히 이해해야 합니다.

```sql
-- Transaction T1
BEGIN;
SELECT * FROM product WHERE id = 1 FOR UPDATE;  -- stock=50 읽음, 배타 락 획득
UPDATE product SET stock = stock - 1 WHERE id = 1;
COMMIT;  -- 락 해제

-- Transaction T2 (동시 실행)
BEGIN;
SELECT * FROM product WHERE id = 1 FOR UPDATE;  -- T1이 끝날 때까지 대기
-- T1 커밋 후 stock=49 읽음
UPDATE product SET stock = stock - 1 WHERE id = 1;
COMMIT;  -- stock=48
```

**핵심:** FOR UPDATE는 **행 단위 배타 락(exclusive row lock)**을 걸어서:
1. 다른 트랜잭션이 동시에 같은 행을 수정하지 못하게 막습니다
2. 대기하던 트랜잭션이 **커밋된 최신 값**을 읽도록 보장합니다

하지만 여기에 중요한 함정이 있습니다: **읽은 값을 반드시 사용하라고 강제하지는 않습니다.**

---

## 사례 1: 상대적 연산 - FOR UPDATE만으로 충분

### 코드 구현

```java
@Transactional
public void decreaseStockByFunding(Long productId) {
    Product product = productSupport.findByIdForUpdate(productId);
    product.decreaseStockByFunding();  // stock = stock - 1
    productRepositoryPort.save(product);
}

// Product 엔티티
public void decreaseStockByFunding() {
    if (this.stock <= 0) {
        throw new ProductException(OUT_OF_STOCK);
    }
    this.stock--;  // 읽은 값을 기반으로 계산
}

// Repository
@Lock(LockModeType.PESSIMISTIC_WRITE)
@Query("SELECT p FROM Product p WHERE p.id = :id")
Optional<Product> findByIdForUpdate(@Param("id") Long id);
```

### 동시성 시나리오

```
초기 상태: stock = 50

[T1: 펀딩A 차감]
FOR UPDATE → stock=50 읽음, 락 획득
stock-- → 50 - 1 = 49
COMMIT → 락 해제

[T2: 펀딩B 차감]
FOR UPDATE → 대기...
→ T1 커밋 후 stock=49 읽음, 락 획득
stock-- → 49 - 1 = 48
COMMIT

✓ 결과: 48 (두 차감 모두 정상 반영)
```

### 왜 안전한가?

```
읽기(49) → 계산(49-1) → 쓰기(48)
 ↑____________________|
    같은 값을 사용
```

FOR UPDATE로 읽은 값 `49`를 그대로 계산에 사용(`49 - 1`)하므로, 읽은 값과 쓴 값 사이에 논리적 연결이 보장됩니다. **CAS 검증이 불필요합니다.**

---

## 사례 2: 절대적 세팅 - FOR UPDATE만으로는 부족

### 코드 구현 (CAS 없이)

```java
@Transactional
public ProductUpdateResult updateProduct(Long productId, Long sellerId,
                                          ProductUpdateRequestDto requestDto) {
    Product product = productSupport.findByIdForUpdate(productId);
    validateProductOwner(product, sellerId);

    // CAS 검증 없이 바로 세팅
    product.updateStock(requestDto.stock());  // stock = 30
    productRepositoryPort.save(product);
}

// HTTP 요청
PUT /products/1
{
  "stock": 30  // 판매자가 UI에서 "50"을 보고 "30으로 변경"
}
```

### Lost Update 발생 시나리오

```
초기 상태: stock = 50
판매자 화면: stock = 50 표시 → "30으로 변경" 버튼 클릭

[T2: 펀딩 차감] (먼저 실행)
FOR UPDATE → stock=50 읽음
stock-- → 49
COMMIT

[T1: 판매자 수정] (나중에 실행)
FOR UPDATE → 대기...
→ T2 커밋 후 stock=49 읽음  ← 최신 값 읽음!
updateStock(30) → 30 세팅     ← 하지만 무시됨!
COMMIT

✗ 결과: 30 (T2의 차감이 유실됨!)
```

### 왜 유실되는가?

```
읽기(49) → 무시 → 쓰기(30)
 ↑               ↑
DB에서 온 값    HTTP 요청에서 온 값
```

FOR UPDATE로 `49`를 읽었지만, 실제 쓴 값은 HTTP 요청에 담긴 `30`입니다. 판매자가 화면에서 "50"을 보고 결정한 값이므로, DB에서 49를 읽든 48을 읽든 무관하게 30을 세팅합니다.

**FOR UPDATE가 보장하는 것:** 최신 값(49)을 읽을 수 있음
**FOR UPDATE가 보장 못하는 것:** 코드가 읽은 값을 사용하도록 강제

---

## 해결책: CAS 패턴 적용

### 개선된 코드

```java
public record ProductUpdateRequestDto(
    Integer stock,
    Integer expectedStock  // CAS 검증용 기대값 추가
) {}

@Transactional
public ProductUpdateResult updateProduct(Long productId, Long sellerId,
                                          ProductUpdateRequestDto requestDto) {
    if (requestDto.stock() != null) {
        if (requestDto.expectedStock() == null) {
            throw new ProductException(EXPECTED_STOCK_REQUIRED);
        }

        Product product = productSupport.findByIdForUpdate(productId);
        validateProductOwner(product, sellerId);

        // CAS 검증: DB 값과 클라이언트의 기대값 비교
        if (product.getStock() != requestDto.expectedStock()) {
            throw new ProductException(PRODUCT_STOCK_CHANGED);
        }

        product.updateStock(requestDto.stock());
        productRepositoryPort.save(product);
    }
}
```

### CAS로 보호된 시나리오

```
초기 상태: stock = 50
판매자 화면: stock = 50 표시 → "30으로 변경"

[T2: 펀딩 차감]
FOR UPDATE → stock=50
stock-- → 49
COMMIT

[T1: 판매자 수정]
FOR UPDATE → stock=49 읽음
CAS 검증: product.getStock()(49) != expectedStock(50)
→ PRODUCT_STOCK_CHANGED 예외 발생!

프론트엔드:
- 409 Conflict 응답 수신
- "재고가 변경되었습니다. 최신 정보를 확인해주세요." 메시지 표시
- 최신 재고(49) 다시 조회 후 UI 갱신

판매자 재시도:
PUT /products/1
{
  "stock": 29,
  "expectedStock": 49  // 갱신된 기대값
}

→ CAS 검증 통과 → stock=29 저장

✓ 결과: 29 (판매자가 최신 값을 인지한 상태에서 결정)
```

---

## 판단 기준: 언제 CAS가 필요한가?

```
+------------------------------------------------------------------+
|  연산 유형                | FOR UPDATE만  | FOR UPDATE + CAS    |
|---------------------------|---------------|---------------------|
|  상대적 연산 (stock - N)  |   ✓ 안전      |   불필요             |
|  절대적 세팅 (stock = N)  |   ✗ 유실 가능 |   ✓ 안전             |
+------------------------------------------------------------------+
```

**핵심 질문:**
> "쓰려는 값이 DB에서 읽은 값을 기반으로 계산되는가?"

- **YES** (상대적 연산): FOR UPDATE만으로 충분
  - `stock = stock - 1`
  - `balance = balance + amount`
  - `count = count * 2`

- **NO** (외부에서 온 절대값): CAS 필요
  - `stock = requestDto.stock()`
  - `price = form.getNewPrice()`
  - 사용자 입력, HTTP 요청 파라미터 등

---

## 대안 검토: 절대적 세팅을 상대적 연산으로 바꿀 수 있는가?

기술적으로는 가능합니다:

```java
// 현재 (절대적)
PUT /products/1
{ "stock": 30, "expectedStock": 50 }

// 대안 (상대적)
PATCH /products/1
{ "stockDelta": -20 }  // 50 + (-20) = 30

public void adjustStock(int delta) {
    this.stock += delta;  // 읽은 값 기반 계산
}
```

이렇게 하면 FOR UPDATE만으로 충분하고 CAS가 불필요해집니다.

**하지만 UX 측면에서 문제가 있습니다:**

- 판매자는 "재고를 30개로 **설정**하겠다"로 생각합니다
- "현재 재고에서 -20 **조정**하겠다"가 아닙니다
- 절대값 세팅이 비즈니스 요구사항이라면, CAS 검증이 올바른 선택입니다

---

## 코드 구현

### JPA Lock 설정

```java
// ProductSupport.java
@Repository
public class ProductSupport {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM Product p WHERE p.id = :id")
    Optional<Product> findByIdForUpdate(@Param("id") Long id);
}
```

JPA의 `PESSIMISTIC_WRITE`는 PostgreSQL에서 다음과 같이 변환됩니다:

```sql
SELECT * FROM product WHERE id = ? FOR UPDATE
```

### Exception Handling

```java
// ProductException.java
public enum ProductExceptionType {
    PRODUCT_STOCK_CHANGED(409, "P004", "재고가 변경되었습니다"),
    EXPECTED_STOCK_REQUIRED(400, "P005", "재고 변경 시 expectedStock 필수");
}

// GlobalExceptionHandler.java
@ExceptionHandler(ProductException.class)
public ResponseEntity<ErrorResponse> handleProductException(ProductException e) {
    return ResponseEntity
        .status(e.getType().getStatus())
        .body(new ErrorResponse(e.getType().getCode(), e.getMessage()));
}
```

### Frontend 처리

```typescript
// productApi.ts
async function updateProduct(productId: number, data: UpdateProductRequest) {
  try {
    await api.put(`/products/${productId}`, data);
  } catch (error) {
    if (error.response?.status === 409) {
      // 최신 재고 다시 조회
      const latest = await api.get(`/products/${productId}`);
      alert(`재고가 ${latest.data.stock}개로 변경되었습니다. 확인 후 다시 시도해주세요.`);
      return latest.data;
    }
    throw error;
  }
}
```

---

## 성능 고려사항

### 1. FOR UPDATE의 락 대기 시간

- 재고 수정 트랜잭션이 짧으면 (100ms 이내) 대기 시간이 병목이 되지 않습니다
- 펀딩 차감과 판매자 수정은 빈도가 높지 않아 락 경합이 적습니다

### 2. CAS 실패율

- 판매자 수정은 보통 단일 사용자(판매자)만 수행하므로 CAS 실패가 드뭅니다
- 실패 시 프론트엔드에서 재시도하면 되므로 사용자 경험에 큰 영향이 없습니다

### 3. 낙관적 락 vs 비관적 락

JPA의 `@Version`을 사용한 낙관적 락도 고려할 수 있습니다:

```java
@Entity
public class Product {
    @Version
    private Long version;  // JPA가 자동 관리

    private int stock;
}

// 낙관적 락: FOR UPDATE 없이 UPDATE 시점에 검증
UPDATE product
SET stock = ?, version = version + 1
WHERE id = ? AND version = ?
```

**비교:**

| 항목 | 낙관적 락 | 비관적 락 |
|------|----------|----------|
| 경합 많을 때 | 재시도 빈번 (비효율) | 대기 후 1회 성공 (효율) |
| 경합 적을 때 | 빠름 (락 오버헤드 없음) | 느림 (락 획득 비용) |
| 재고 시스템 | 경합 예상 → 부적합 | 적합 ✓ |

재고는 펀딩이 동시에 몰릴 가능성이 있으므로 **비관적 락이 더 효율적**입니다.

---

## 실제 테스트

### 통합 테스트

```java
@SpringBootTest
@Transactional
class ProductServiceConcurrencyTest {

    @Test
    void 동시_펀딩_차감_시_재고가_정확히_차감된다() throws Exception {
        // Given
        Product product = createProduct(100);
        int threadCount = 10;
        ExecutorService executorService = Executors.newFixedThreadPool(threadCount);
        CountDownLatch latch = new CountDownLatch(threadCount);

        // When: 10개 스레드에서 동시에 차감
        for (int i = 0; i < threadCount; i++) {
            executorService.submit(() -> {
                try {
                    productService.decreaseStockByFunding(product.getId());
                } finally {
                    latch.countDown();
                }
            });
        }
        latch.await();

        // Then
        Product result = productRepository.findById(product.getId()).orElseThrow();
        assertThat(result.getStock()).isEqualTo(90);
    }

    @Test
    void 펀딩_차감_중_판매자_수정_시_CAS_검증으로_Lost_Update_방지() {
        // Given
        Product product = createProduct(50);

        // When: T1에서 펀딩 차감 (50→49)
        productService.decreaseStockByFunding(product.getId());

        // Then: T2에서 판매자가 stock=30 요청 (expectedStock=50)
        assertThatThrownBy(() ->
            productService.updateProduct(
                product.getId(),
                sellerId,
                new ProductUpdateRequestDto(30, 50)  // expectedStock=50은 outdated
            )
        )
        .isInstanceOf(ProductException.class)
        .hasMessageContaining("PRODUCT_STOCK_CHANGED");
    }
}
```

---

## 교훈

1. **비관적 락은 "읽기"만 보호한다**
   FOR UPDATE는 최신 값을 읽도록 보장하지만, 읽은 값을 사용하라고 강제하지 않습니다.

2. **연산 유형에 따라 전략이 다르다**
   - 상대적 연산 (`stock - 1`): FOR UPDATE만으로 충분
   - 절대적 세팅 (`stock = 30`): CAS 검증 추가 필수

3. **외부 입력은 항상 검증하라**
   HTTP 요청, 사용자 입력 등 외부에서 온 값은 DB 상태와 무관하므로 CAS로 일관성을 보장해야 합니다.

4. **UX를 고려한 설계**
   기술적으로 상대적 연산으로 바꿀 수 있어도, 비즈니스 요구사항(절대값 세팅)이 우선입니다.

5. **실패는 나쁜 것이 아니다**
   CAS 실패는 데이터 불일치를 사전에 방지하는 안전장치입니다. 프론트엔드에서 재시도 UX를 제공하면 충분합니다.

---

## 참고 자료

- [PostgreSQL SELECT FOR UPDATE Documentation](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
- [Spring Data JPA Locking](https://docs.spring.io/spring-data/jpa/reference/jpa/locking.html)
- [Vlad Mihalcea - Optimistic vs Pessimistic Locking](https://vladmihalcea.com/optimistic-vs-pessimistic-locking/)
- [Martin Kleppmann - Designing Data-Intensive Applications (Chapter 7: Transactions)](https://dataintensive.net/)
- [Baeldung - Pessimistic Locking in JPA](https://www.baeldung.com/jpa-pessimistic-locking)
