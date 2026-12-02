---
title: "결제 시스템 종합 가이드: 아키텍처부터 운영까지"
summary: "선물 펀딩 플랫폼 Giftify의 결제 시스템(bc/money 모듈)은 Hexagonal Architecture와 Spring Modulith를 기반으로 설계되었습니다. Toss Payments를 PG사로 사용하며, 예치금 충전(CHARGE)과 펀딩 참여(FUNDING) 두 가지 결제 타입을 지원합니다. 이 문서는 시스템 아키텍처, API 명세, 결제 흐름, 도메인 모델, 에러 처리, 트러블슈팅까지 결제 시스템의 모든 것을 다룹니다."
publishedAt: 2026-02-27
category: backend
tags: ["payment", "toss-payments", "hexagonal-architecture", "spring-modulith", "api"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-13-payment-system-comprehensive-wiki.md"
---
## 요약

선물 펀딩 플랫폼 Giftify의 결제 시스템(bc/money 모듈)은 Hexagonal Architecture와 Spring Modulith를 기반으로 설계되었습니다. Toss Payments를 PG사로 사용하며, 예치금 충전(CHARGE)과 펀딩 참여(FUNDING) 두 가지 결제 타입을 지원합니다. 이 문서는 시스템 아키텍처, API 명세, 결제 흐름, 도메인 모델, 에러 처리, 트러블슈팅까지 결제 시스템의 모든 것을 다룹니다.

## 배경: 왜 Hexagonal Architecture인가

결제 시스템은 다음과 같은 특성 때문에 변경에 민감합니다:
- **PG사 교체 가능성**: Toss에서 다른 PG사로 전환할 수 있어야 함
- **결제 수단 확장**: 카드, 예치금 외에 간편결제, 포인트 등 추가 가능
- **BC 간 통신**: Order, Wallet, Settlement 등 다른 도메인과 협력 필요

Hexagonal Architecture (Ports & Adapters)는 이런 변경을 도메인 로직에 영향 없이 처리할 수 있게 합니다.

## 시스템 아키텍처

### 모듈 구조

```
bc/money/
├── domain/                   # 순수 Java (Spring 의존 X)
│   ├── payment/
│   │   ├── Payment          # 도메인 모델
│   │   ├── PaymentStatus    # 상태 열거형
│   │   └── PaymentHistory   # 이력 엔티티
│   └── wallet/
│       ├── Wallet
│       └── WalletHistory
│
├── application/              # UseCase + Port 인터페이스
│   ├── provides/            # Inbound Port (외부 → 도메인)
│   │   ├── PaymentService
│   │   └── WalletService
│   └── requires/            # Outbound Port (도메인 → 외부)
│       ├── PaymentRepository
│       └── PgPaymentPort
│
├── adapter/                  # 기술 구현체
│   ├── inbound/
│   │   ├── web/             # REST API
│   │   │   ├── PaymentController
│   │   │   └── PgWebhookController
│   │   └── event/           # 이벤트 리스너
│   │       └── WalletEventListener
│   └── outbound/
│       ├── jpa/             # 데이터베이스
│       │   └── PaymentRepositoryAdapter
│       └── pg/              # PG 연동
│           └── TossPaymentsClient
│
└── bootstrap/                # Spring Boot 설정
```

### 계층 간 의존성 방향

```
┌────────────────────────────────────────┐
│        Adapter (Inbound)               │
│  Controller, EventListener, Scheduler  │
└──────────────┬─────────────────────────┘
               │ 의존
               ↓
┌────────────────────────────────────────┐
│         Application Layer              │
│  UseCase, Command/Result, Port 정의   │
└──────────────┬─────────────────────────┘
               │ 의존
               ↓
┌────────────────────────────────────────┐
│          Domain Layer                  │
│  Payment, Wallet (순수 비즈니스 로직) │
└────────────────────────────────────────┘
               ↑
               │ 구현 (의존성 역전)
               │
┌──────────────┴─────────────────────────┐
│        Adapter (Outbound)              │
│  JPA, TossClient (Port 구현체)         │
└────────────────────────────────────────┘
```

**핵심 원칙**: 도메인 계층은 어떤 프레임워크에도 의존하지 않습니다. Spring, JPA, Toss API 등은 모두 Adapter에서만 사용됩니다.

### BC 간 통신 전략

| 통신 유형 | 사용 시점 | 구현 방식 | 예시 |
|----------|----------|----------|------|
| 동기 (Sync) | 조회 (Query) | Port Interface | Order BC → Payment BC: 결제 상태 조회 |
| 비동기 (Async) | 명령 (Command) | Spring Event | Payment BC → Wallet BC: 충전 완료 통지 |

**Payment BC가 발행하는 이벤트**:
- `PaymentSucceededEvent`: 결제 성공 → Wallet BC가 예치금 충전
- `PaymentCanceledEvent`: 결제 취소 → Order BC가 주문 취소 처리
- `PaymentRefundedEvent`: 결제 환불 → Settlement BC가 정산 철회

## API 명세

### 1. 예치금 충전 흐름 (CHARGE)

**Step 1: 결제 설정 조회**

프론트엔드에서 Toss SDK를 초기화하기 위한 clientKey를 조회합니다.

```http
GET /api/payments/config
```

```json
{
  "clientKey": "test_ck_xxxxxxxxxxxxxxx"
}
```

**Step 2: 충전 결제 생성**

서버에 Payment 엔티티를 PENDING 상태로 생성합니다.

```http
POST /api/payments/charge
Authorization: Bearer {token}

{
  "amount": 10000
}
```

```json
{
  "paymentId": 1,
  "orderId": "GFTFY_CHARGE_abc123...",
  "amount": 10000,
  "status": "PENDING"
}
```

**Step 3: 클라이언트에서 Toss 결제창 호출**

```javascript
const tossPayments = TossPayments(clientKey);

await tossPayments.requestPayment('카드', {
  amount: 10000,
  orderId: "GFTFY_CHARGE_abc123...",
  orderName: "예치금 충전",
  successUrl: `${window.location.origin}/payment/success`,
  failUrl: `${window.location.origin}/payment/fail`,
});
```

사용자가 결제를 완료하면 `successUrl`로 리다이렉트되며, `paymentKey`가 쿼리 파라미터로 전달됩니다.

**Step 4: 결제 승인 (백엔드)**

프론트엔드는 받은 `paymentKey`로 승인 API를 호출합니다.

```http
POST /api/payments/confirm
Authorization: Bearer {token}

{
  "paymentKey": "tgen_20240123_xxxxx",
  "paymentId": 1,
  "amount": 10000
}
```

서버는 다음 검증을 수행합니다:
1. `paymentId`로 Payment 조회
2. 요청 금액과 DB 저장 금액 일치 확인
3. Toss Payments API에 confirm 요청
4. 성공 시 Payment 상태를 PAID로 변경
5. `PaymentSucceededEvent` 발행 → Wallet BC가 예치금 충전

```json
{
  "paymentId": 1,
  "status": "PAID",
  "message": "결제가 완료되었습니다."
}
```

### 2. 펀딩 참여 결제 (예치금 전용)

현재는 예치금만으로 펀딩에 참여할 수 있습니다.

```http
POST /api/payments/initiate
Authorization: Bearer {token}

{
  "orderId": "funding-order-123",
  "amount": 5000
}
```

**성공 응답 (예치금 잔액 충분)**:
```json
{
  "orderId": "funding-order-123",
  "walletUsed": 5000,
  "pgPaymentRequired": 0,
  "completed": true
}
```

**실패 응답 (예치금 부족)**:
```json
{
  "code": "PAY_303",
  "message": "예치금이 부족합니다."
}
```

### 3. PG 취소 웹훅

Toss에서 결제 취소 시 웹훅을 발송합니다. HMAC-SHA256 서명 검증으로 위변조를 방지합니다.

```http
POST /api/payments/webhook/pg/cancel
Content-Type: application/json
X-Toss-Signature: {signature}

{
  "paymentKey": "tgen_xxx",
  "orderId": "GFTFY_CHARGE_xxx",
  "status": "CANCELED"
}
```

## 결제 흐름: 시퀀스 다이어그램

### 예치금 충전 (CHARGE) 전체 흐름

```
Client → Server: POST /charge (amount: 10000)
Server → DB: save Payment (PENDING)
Server → Client: {orderId, paymentId}

Client → Toss: Toss SDK 결제창 호출
Toss → Client: {paymentKey}

Client → Server: POST /confirm (paymentKey, amount)
Server → DB: 금액 검증
Server → Toss: POST /v1/payments/confirm
Toss → Server: {status: DONE}

Server → DB: update Payment (PAID)
Server → EventBus: PaymentSucceededEvent
EventBus → WalletService: charge(memberId, 10000)
WalletService → DB: update Wallet (balance += 10000)

Server → Client: {status: PAID}
```

### 펀딩 참여 (예치금 전용)

```
Client → Server: POST /initiate (orderId, amount: 5000)
Server → WalletService: getBalance(memberId)
WalletService → Server: {balance: 5000}

Server → DB: save Payment (PENDING)
Server → WalletService: withdraw(memberId, 5000)
WalletService → DB: update Wallet (balance -= 5000)

Server → DB: update Payment (PAID)
Server → Client: {completed: true}
```

## 도메인 모델

### Payment 엔티티

```java
public class Payment {
    private Long id;
    private Long userId;              // 결제자
    private PaymentType type;         // CHARGE | FUNDING
    private String orderId;           // GFTFY_CHARGE_{UUID} 형식
    private PaymentStatus status;     // PENDING, PAID, CANCELED 등
    private Money amount;             // PG 결제액
    private String paymentKey;        // Toss 거래 ID
    private PaymentMethod method;     // CARD | WALLET
    private Money walletUsedAmount;   // 사용된 예치금
    private LocalDateTime paidAt;     // 결제 완료 시각
}
```

**orderId 생성 규칙**:
- CHARGE: `GFTFY_CHARGE_{UUID}`
- FUNDING: `GFTFY_FUNDING_{UUID}`

이 규칙으로 Toss API 요청 시 주문 ID 중복을 방지합니다.

### PaymentStatus 상태 머신

```
PENDING (결제 대기)
  ↓
  ├─→ PAID (결제 완료)
  │     ├─→ SETTLED (정산 완료, 환불 불가)
  │     └─→ REFUNDED (환불 완료)
  │
  ├─→ CANCELED (취소됨, 결제 타임아웃 등)
  └─→ FAILED (실패함, PG 승인 실패)
```

**상태 전이 규칙**:
- PENDING → PAID: `markAsPaid()` 메서드로만 전이
- PAID → SETTLED: 정산 배치 작업에서 처리
- SETTLED 상태에서는 환불 불가

### Wallet 엔티티

```java
public class Wallet {
    private Long memberId;
    private Money balance;

    public void charge(Money amount) {
        if (amount.isLessThan(Money.of(1000))) {
            throw new WalletException(WALLET_CHARGE_AMOUNT_BELOW_MINIMUM);
        }
        this.balance = this.balance.plus(amount);
    }

    public void withdraw(Money amount) {
        if (balance.isLessThan(amount)) {
            throw new WalletException(INSUFFICIENT_BALANCE);
        }
        this.balance = this.balance.minus(amount);
    }
}
```

**비즈니스 규칙**:
- 최소 충전 금액: 1,000원
- 잔액 부족 시 예외 발생

## Toss Payments 연동

### 인증 방식

Toss API는 Basic Authentication을 사용합니다:

```
Authorization: Basic base64({secretKey}:)
```

주의: secretKey 뒤에 콜론(`:`)을 붙이고 base64 인코딩합니다.

### Confirm API 호출

```http
POST https://api.tosspayments.com/v1/payments/confirm
Authorization: Basic {base64_encoded_secret}
Content-Type: application/json

{
  "paymentKey": "tgen_xxx",
  "orderId": "GFTFY_CHARGE_xxx",
  "amount": 10000
}
```

**성공 응답**:
```json
{
  "paymentKey": "tgen_xxx",
  "orderId": "GFTFY_CHARGE_xxx",
  "status": "DONE",
  "totalAmount": 10000,
  "approvedAt": "2024-01-23T15:30:00+09:00"
}
```

### 웹훅 서명 검증

Toss는 웹훅 요청에 `X-Toss-Signature` 헤더를 포함합니다. HMAC-SHA256으로 페이로드를 서명하여 위변조를 방지합니다.

```java
public boolean validate(String rawPayload, String signature) {
    String computed = hmacSha256(rawPayload, webhookSecretKey);
    return MessageDigest.isEqual(
        computed.getBytes(),
        signature.getBytes()
    );
}
```

## 테스트 및 운영 가이드

### 환경변수 설정

```bash
# .env
TOSSPAYMENTS_SECRET_KEY=test_sk_xxxxxxxxxxxxxxx
TOSSPAYMENTS_CLIENT_KEY=test_ck_xxxxxxxxxxxxxxx
```

### 테스트 모드 특징

| 항목 | 테스트 모드 | 운영 모드 |
|-----|-----------|----------|
| 키 prefix | `test_` | `live_` |
| 실제 결제 | X (가상 승인) | O (실제 카드 결제) |
| 카드 번호 | 아무 16자리 | 실제 카드만 가능 |
| 일일 한도 | 없음 | 카드사별 한도 |

### API 테스트 (curl)

```bash
# 1. clientKey 조회
curl http://localhost:8080/api/payments/config

# 2. 충전 요청 생성
curl -X POST http://localhost:8080/api/payments/charge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"amount": 10000}'

# 3. 결제 승인
curl -X POST http://localhost:8080/api/payments/confirm \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "paymentKey": "tgen_xxx",
    "paymentId": 1,
    "amount": 10000
  }'
```

## 에러 코드 및 트러블슈팅

### 주요 에러 코드

| 코드 | 이름 | 원인 | 해결 방법 |
|-----|------|------|----------|
| PAY_302 | AMOUNT_MISMATCH | confirm 금액과 DB 금액 불일치 | 프론트엔드 전송 금액 확인 |
| PAY_303 | INSUFFICIENT_WALLET_BALANCE | 예치금 부족 | 충전 후 재시도 안내 |
| PAY_401 | PG_APPROVAL_FAILED | Toss API 승인 실패 | paymentKey, orderId 검증 |

### 트러블슈팅: "결제 금액이 일치하지 않습니다"

**증상**: confirm 요청 시 `PAY_302` 에러

**원인**:
1. 프론트엔드에서 Toss SDK에 전달한 amount
2. 서버에서 `/charge`로 생성한 Payment의 amount
3. confirm 요청 body의 amount

이 세 금액이 일치해야 합니다.

**해결**:
1. `/charge` 응답의 amount를 로컬 스토리지에 저장
2. Toss SDK 호출 시 해당 값 사용
3. confirm 요청 시 동일한 값 전달

### 트러블슈팅: 웹훅 서명 검증 실패

**증상**: PG 취소 웹훅이 403 응답

**원인**: Raw payload를 파싱 후 재직렬화하여 서명 불일치

**해결**: Request body를 String으로 직접 읽어 검증

```java
@PostMapping("/webhook/pg/cancel")
public ResponseEntity<Void> handleCancelWebhook(
    @RequestBody String rawPayload,
    @RequestHeader("X-Toss-Signature") String signature
) {
    if (!webhookValidator.validate(rawPayload, signature)) {
        return ResponseEntity.status(403).build();
    }
    // ...
}
```

## 교훈

### 1. Hexagonal Architecture는 PG사 교체를 쉽게 만든다

Toss에서 다른 PG사로 전환하려면:
1. `PgPaymentPort` 인터페이스는 그대로 유지
2. `TossPaymentsClient` 대신 새 Adapter 구현
3. Spring 설정에서 빈만 교체

도메인 로직과 Application 서비스는 한 줄도 수정하지 않습니다.

### 2. 이벤트 기반 통신으로 BC 간 결합도 감소

Payment BC가 Wallet BC를 직접 호출하지 않고 이벤트를 발행합니다. 이렇게 하면:
- Wallet BC가 없어도 Payment BC는 정상 작동
- 나중에 Point BC, Coupon BC 등이 추가되어도 Payment BC는 무수정

### 3. 도메인 순수성이 테스트를 쉽게 만든다

`Payment.markAsPaid()` 같은 도메인 메서드는 Spring, JPA 없이 순수 Java로 작성되어:
- 단위 테스트가 빠름 (Spring Context 로딩 불필요)
- Mock 객체 최소화
- 비즈니스 로직에 집중 가능

### 4. API 문서는 코드와 함께 진화해야 한다

이 Wiki 문서는 코드 변경 시마다 함께 업데이트합니다. 문서가 오래되면:
- 신규 팀원이 혼란스러워함
- 트러블슈팅이 어려워짐
- 결국 코드를 직접 읽어야 함

## 참고 자료

- [Toss Payments 개발자 문서](https://docs.tosspayments.com/)
- [Hexagonal Architecture - Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)
- [Spring Modulith Reference](https://docs.spring.io/spring-modulith/reference/)
- Giftify 프로젝트 소스 코드: `bc/money/` 모듈
