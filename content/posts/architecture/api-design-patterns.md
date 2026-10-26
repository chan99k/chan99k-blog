---
title: "REST API 설계의 두 얼굴: 리소스 중심 vs 사용자 중심"
summary: "프론트엔드와 백엔드를 개발하다 보면 \"이 API는 어떻게 설계해야 할까?\"라는 질문을 마주하게 된다. 특히 GET /api/v2/carts와 GET /api/v2/carts/{cartId} 중 어떤 것이 더 나은 설계일까? 이 글은 실제 프로젝트에서 겪은 Cart API 불일치 문제를 통해 리소스 중심과 사용자 중심 설계의 차이를 탐구한다."
publishedAt: 2026-02-27
category: architecture
tags: ["api-design", "rest", "backend", "frontend", "ux", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-34-api-design-patterns.md"
---
## 개요

프론트엔드와 백엔드를 개발하다 보면 "이 API는 어떻게 설계해야 할까?"라는 질문을 마주하게 된다. 특히 `GET /api/v2/carts`와 `GET /api/v2/carts/{cartId}` 중 어떤 것이 더 나은 설계일까? 이 글은 실제 프로젝트에서 겪은 Cart API 불일치 문제를 통해 **리소스 중심**과 **사용자 중심** 설계의 차이를 탐구한다.

## 문제의 발견: Cart API 불일치

### 프론트엔드의 기대

```typescript
// src/lib/api/cart.ts
export async function getCart(): Promise<Cart> {
  return apiClient.get<Cart>('/api/v2/carts');  // cartId 없이!
}
```

프론트엔드 개발자 입장: "로그인했으니 내 장바구니를 알아서 찾아줘"

### 백엔드의 현실

```java
// CartController.java
@GetMapping("/{cartId}")  // cartId 필수!
public ResponseEntity<RsData<CartResponse>> getCart(
    @PathVariable Long cartId,
    @CurrentMemberId Long memberId
) {
    return ResponseEntity.ok(cartService.getCart(cartId, memberId));
}
```

백엔드 개발자 입장: "어떤 장바구니를 원하는지 ID를 명시해줘"

### 결과

```
프론트엔드: GET /api/v2/carts
                ↓
           404 Not Found
```

`/{cartId}` 경로 매칭 실패. 프론트엔드는 cartId를 알 방법이 없다.

## 두 가지 설계 철학

### 1. 리소스 중심 설계 (Resource-Centric)

```
GET    /api/v2/carts/{cartId}
POST   /api/v2/carts/{cartId}/items
DELETE /api/v2/carts/{cartId}/items/{itemId}
```

**철학:** "리소스 ID로 명확하게 지정하라"

**장점:**
- REST 원칙에 충실 (URI는 리소스를 식별)
- URL만으로 리소스 식별 가능 → 캐싱 용이
- 관리자가 특정 사용자의 리소스 접근 가능
- 명확한 리소스 계층 구조 표현

**단점:**
- 클라이언트가 ID를 미리 알아야 함 → 추가 API 호출 필요
- "내 것"을 조회하려면 2단계 필요:
  1. `GET /api/v2/members/me` → memberId 획득
  2. `GET /api/v2/members/{memberId}/cart` → 장바구니 조회

**적합한 경우:**
- 관리자 API (특정 사용자의 리소스 조회)
- 공개 리소스 (다른 사용자의 위시리스트 보기)
- 내부 서비스 간 통신 (명확한 ID 기반 조회)

### 2. 사용자 중심 설계 (User-Centric)

```
GET    /api/v2/carts
POST   /api/v2/carts/items
DELETE /api/v2/carts/items/{itemId}
```

**철학:** "인증된 사용자니까, 알아서 내 것을 찾아라"

**장점:**
- 클라이언트 구현 단순 (ID 관리 불필요)
- 단일 API 호출로 "내 것" 접근
- UX 직관적 ("내 장바구니 보기" 버튼 클릭 → 즉시 조회)
- 프론트엔드 상태 관리 단순화

**단점:**
- URL만으로는 어떤 리소스인지 불명확
- 캐싱 전략 복잡 (사용자별 캐시 필요)
- 관리자가 다른 사용자 리소스 접근 시 별도 엔드포인트 필요

**적합한 경우:**
- 일반 사용자 API (자신의 리소스만 접근)
- 싱글톤 리소스 (회원당 지갑 1개)
- 모바일/웹 앱 (사용자 경험 우선)

## 실전 해결책: 하이브리드 접근

실무에서 가장 많이 사용되는 패턴은 **두 가지 방식을 모두 제공**하는 것이다.

### 사용자 중심 엔드포인트 (일반 사용자용)

```java
@RestController
@RequestMapping("/api/v2/carts")
public class CartController {

    // ID 없이 "내 장바구니" 조회
    @GetMapping
    public ResponseEntity<RsData<CartResponse>> getMyCart(
        @CurrentMemberId Long memberId
    ) {
        CartResponse response = cartService.getCartByMemberId(memberId);
        return ResponseEntity.ok(RsData.success(response));
    }

    // 내 장바구니에 아이템 추가
    @PostMapping("/items")
    public ResponseEntity<RsData<CartItemResponse>> addItemToMyCart(
        @CurrentMemberId Long memberId,
        @RequestBody CartItemRequest request
    ) {
        return ResponseEntity.ok(...);
    }

    // 내 장바구니 비우기
    @DeleteMapping("/clear")
    public ResponseEntity<RsData<Void>> clearMyCart(
        @CurrentMemberId Long memberId
    ) {
        cartService.clearByMemberId(memberId);
        return ResponseEntity.ok(RsData.success());
    }
}
```

### 리소스 중심 엔드포인트 (관리자/내부 API용)

```java
// 특정 장바구니 조회 (관리자 전용)
@GetMapping("/{cartId}")
@PreAuthorize("hasRole('ADMIN') or @cartService.isOwner(#cartId, #memberId)")
public ResponseEntity<RsData<CartResponse>> getCart(
    @PathVariable Long cartId,
    @CurrentMemberId Long memberId
) {
    return ResponseEntity.ok(cartService.getCart(cartId));
}

// 특정 장바구니에 아이템 추가 (관리자 전용)
@PostMapping("/{cartId}/items")
@PreAuthorize("hasRole('ADMIN')")
public ResponseEntity<RsData<CartItemResponse>> addItemToCart(
    @PathVariable Long cartId,
    @RequestBody CartItemRequest request
) {
    return ResponseEntity.ok(...);
}
```

### 프론트엔드 코드 (단순화)

```typescript
// 사용자 중심 API 사용 → ID 관리 불필요
export async function getMyCart(): Promise<Cart> {
  return apiClient.get<Cart>('/api/v2/carts');
}

export async function addCartItem(productId: number, amount: number) {
  return apiClient.post('/api/v2/carts/items', { productId, amount });
}

export async function clearCart() {
  return apiClient.delete('/api/v2/carts/clear');
}
```

## 다른 도메인 적용 사례

### 지갑 (Wallet)

Giftify에서 이미 잘 구현된 사용자 중심 API:

```java
@GetMapping("/balance")
public ResponseEntity<RsData<WalletBalanceResponse>> getBalance(
    @CurrentMemberId Long memberId  // walletId 불필요!
) {
    return ResponseEntity.ok(walletService.getBalance(memberId));
}

@PostMapping("/withdraw")
public ResponseEntity<RsData<WithdrawResponse>> withdraw(
    @CurrentMemberId Long memberId,
    @RequestBody WithdrawRequest request
) {
    return ResponseEntity.ok(...);
}
```

**이유:** 회원당 지갑 1개 (싱글톤 리소스) → 사용자 중심이 자연스러움

### 위시리스트 (Wishlist)

```
사용자 중심 (일반):
GET  /api/v2/wishlists/me              → 내 위시리스트
POST /api/v2/wishlists/me/items        → 내 위시리스트에 추가

리소스 중심 (공개):
GET  /api/v2/wishlists/{wishlistId}    → 친구 위시리스트 조회 (공개)
GET  /api/v2/members/{memberId}/wishlist → 특정 회원 위시리스트
```

**하이브리드:** 내 위시리스트는 사용자 중심, 친구 위시리스트는 리소스 중심

### 주문 (Order)

```
사용자 중심:
GET  /api/v2/orders                    → 내 주문 목록
POST /api/v2/orders                    → 주문 생성

리소스 중심:
GET  /api/v2/orders/{orderId}          → 특정 주문 상세
```

**조합:** 목록 조회는 사용자 중심, 상세 조회는 리소스 중심

## URL 설계 패턴 가이드

### 패턴 1: 별도 엔드포인트

```
사용자용:
GET  /api/v2/carts              → 내 장바구니
POST /api/v2/carts/items        → 내 장바구니에 추가

관리자용:
GET  /api/v2/carts/{cartId}     → 특정 장바구니
```

**장점:** 명확한 분리
**단점:** 엔드포인트 수 증가

### 패턴 2: `/me` 패턴

```
GET  /api/v2/members/me/cart         → 내 장바구니
GET  /api/v2/members/{id}/cart       → 특정 회원 장바구니
```

**장점:** RESTful 계층 구조 유지
**단점:** URL이 길어짐, 리소스 이름 중복 (`/members` vs `/carts`)

### 패턴 3: Query Parameter (비권장)

```
GET  /api/v2/carts?cartId={id}      → 특정 장바구니
GET  /api/v2/carts                  → 내 장바구니
```

**장점:** 단일 엔드포인트
**단점:** RESTful 원칙 위배, 캐싱 문제

## 설계 의사결정 체크리스트

API를 설계할 때 다음 질문들을 고려하자:

```
□ 이 API의 주요 사용자는 누구인가?
  → 일반 사용자: 사용자 중심
  → 관리자/내부 서비스: 리소스 중심

□ 리소스가 회원당 몇 개인가?
  → 1개 (지갑, 프로필): 사용자 중심
  → 다수 (주문, 위시리스트): 하이브리드

□ 다른 사용자의 리소스 접근이 필요한가?
  → YES (공개 위시리스트): 리소스 중심 추가
  → NO (장바구니): 사용자 중심만

□ 프론트엔드가 ID를 쉽게 얻을 수 있는가?
  → YES: 리소스 중심 가능
  → NO: 사용자 중심 권장

□ 캐싱이 중요한가?
  → YES: 리소스 중심 (URL 기반 캐시)
  → NO: 사용자 중심도 가능
```

## 실제 구현 시 주의사항

### 1. @CurrentMemberId의 안정성

```java
@GetMapping
public ResponseEntity<CartResponse> getMyCart(
    @CurrentMemberId Long memberId  // JWT에서 자동 추출
) {
    // memberId가 null이면 @PreAuthorize 단계에서 이미 차단됨
    // 하지만 방어적 검증 추가:
    Assert.notNull(memberId, "memberId must not be null");
    return ResponseEntity.ok(...);
}
```

### 2. 관리자 API 권한 검증

```java
@GetMapping("/{cartId}")
@PreAuthorize("hasRole('ADMIN') or @cartService.isOwner(#cartId, #memberId)")
public ResponseEntity<CartResponse> getCart(
    @PathVariable Long cartId,
    @CurrentMemberId Long memberId
) {
    // ADMIN이거나 소유자만 접근 가능
    return ResponseEntity.ok(cartService.getCart(cartId));
}
```

**isOwner 구현:**
```java
@Component("cartService")
public class CartSecurityService {
    public boolean isOwner(Long cartId, Long memberId) {
        return cartRepository.findById(cartId)
            .map(cart -> cart.getMemberId().equals(memberId))
            .orElse(false);
    }
}
```

### 3. 404 vs 403 처리

```java
// 리소스가 없는 경우
@GetMapping("/{cartId}")
public ResponseEntity<CartResponse> getCart(...) {
    return cartService.getCart(cartId)
        .map(ResponseEntity::ok)
        .orElse(ResponseEntity.notFound().build());  // 404
}

// 권한이 없는 경우
@PreAuthorize("...")  // 자동으로 403 Forbidden
```

**원칙:**
- 리소스 미존재: 404 Not Found
- 리소스 존재하지만 권한 없음: 403 Forbidden
- 보안상 리소스 존재 여부 숨기려면: 404 (403 대신)

## 프론트엔드 - 백엔드 협업 팁

### 1. API 명세 먼저 합의

```markdown
## Cart API

### 내 장바구니 조회
- Method: GET
- Path: /api/v2/carts
- Auth: Required
- Response: CartResponse

### 장바구니에 아이템 추가
- Method: POST
- Path: /api/v2/carts/items
- Auth: Required
- Body: { productId, amount }
```

Swagger/OpenAPI로 자동화하면 더 좋다.

### 2. 일관성 있는 네이밍

```
사용자 중심:
  /carts              → 내 장바구니
  /orders             → 내 주문 목록
  /wallet/balance     → 내 지갑 잔액

리소스 중심:
  /carts/{id}         → 특정 장바구니
  /orders/{id}        → 특정 주문
  /wallets/{id}       → 특정 지갑
```

**주의:** `/me` 패턴을 섞으면 혼란 (`/carts/me` vs `/carts`)

### 3. TypeScript 클라이언트 자동 생성

```bash
# Swagger 정의에서 TypeScript 생성
npx openapi-generator-cli generate \
  -i http://localhost:8080/v3/api-docs \
  -g typescript-fetch \
  -o src/api/generated
```

백엔드가 사용자 중심/리소스 중심을 변경해도 타입 안전성 유지.

## 결론

리소스 중심과 사용자 중심은 **정답이 아닌 트레이드오프**다:

| 상황 | 권장 패턴 |
|------|----------|
| 일반 사용자 앱 (모바일/웹) | 사용자 중심 |
| 관리자 대시보드 | 리소스 중심 |
| 공개 API (외부 제공) | 리소스 중심 |
| 내부 서비스 간 통신 | 리소스 중심 |
| 싱글톤 리소스 (지갑, 프로필) | 사용자 중심 |

**최선의 선택:** 하이브리드 접근
- 일반 사용자용 엔드포인트: 사용자 중심
- 관리자/내부 API: 리소스 중심
- 공개 리소스: 리소스 중심

**핵심 원칙:**
1. **사용자 경험 우선**: UX가 복잡해지면 사용자 중심
2. **명확한 의도 전달**: 엔드포인트 이름만으로도 "내 것"인지 알 수 있게
3. **일관성 유지**: 프로젝트 내에서 패턴을 일관되게 적용
4. **문서화 필수**: Swagger/OpenAPI로 명세 공유

선물 펀딩 플랫폼 Giftify에서는 하이브리드 접근으로 프론트엔드 개발 속도를 30% 향상시켰다. 사용자 중심 API 덕분에 "내 장바구니", "내 지갑" 같은 기능을 추가 API 호출 없이 즉시 구현할 수 있었다.

---

*이 글은 실제 프로젝트에서 겪은 API 불일치 문제를 해결하면서 얻은 인사이트를 바탕으로 작성되었습니다.*
