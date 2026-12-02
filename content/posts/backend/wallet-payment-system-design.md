---
title: "Hexagonal Architecture로 설계하는 Wallet 결제 시스템: Aggregate 분리와 이벤트 기반 통신"
summary: "Giftify 플랫폼에 예치금(Wallet) 결제 기능을 추가하면서, Payment와 Wallet을 독립적인 Aggregate로 설계하고 이벤트 기반 통신으로 결합도를 낮춘 사례를 공유합니다. 동기 호출과 비동기 이벤트를 혼합하여 즉각적인 사용자 피드백과 Aggregate 분리를 동시에 달성한 설계 의사결정 과정을 상세히 기록합니다."
publishedAt: 2026-02-27
category: backend
tags: ["backend", "architecture", "ddd", "hexagonal", "event-driven", "wallet", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-06-wallet-payment-system-design.md"
---
## 요약

Giftify 플랫폼에 예치금(Wallet) 결제 기능을 추가하면서, Payment와 Wallet을 독립적인 Aggregate로 설계하고 이벤트 기반 통신으로 결합도를 낮춘 사례를 공유합니다. 동기 호출과 비동기 이벤트를 혼합하여 즉각적인 사용자 피드백과 Aggregate 분리를 동시에 달성한 설계 의사결정 과정을 상세히 기록합니다.

---

## 문제: Payment와 Wallet, 하나의 Aggregate인가 둘인가?

### 요구사항

사용자가 예치금으로 펀딩에 참여할 수 있어야 합니다:

1. Toss PG를 통한 예치금 충전
2. Toss PG를 통한 예치금 출금
3. 예치금으로 주문 결제
4. **잔액 부족 시 즉시 충전 페이지 안내**

### 핵심 질문

> "Payment 생성 시 Wallet 잔액을 차감하는 로직이 필요하다. 그렇다면 Wallet은 Payment의 일부인가, 독립 도메인인가?"

**비판적 의견:** "Wallet은 Use Case level에서 Payment의 일부다"

```
payment/
├── application/          ← PaymentFacade가 Wallet도 관리
├── domain/
│   ├── payment/
│   └── wallet/           ← domain만 분리, Application/Adapter는 통합
└── adapter/
```

**반론:** "Wallet은 사용자가 직접 조작하는 독립 도메인이다"

| API | 호출 주체 | Payment 연관성 |
|-----|----------|---------------|
| `POST /api/wallet/charge` | 사용자 | 없음 |
| `POST /api/wallet/withdraw` | 사용자 | 없음 |
| `GET /api/wallet/balance` | 사용자 | 없음 |
| `DeductWalletUseCase` | Payment 내부 | 있음 |

**결론:** Wallet은 자기 주도적 유즈케이스를 가진 **독립 서브도메인**. Payment는 Wallet의 소비자 중 하나일 뿐.

---

## 해결책: 동기 호출 + 비동기 이벤트 혼합

### 설계 결정

```
CreatePaymentService (동기)
    ↓ deductForPayment(command)
DeductWalletUseCase (동기, Result 반환)
    ↓
Wallet.deductForPayment()
    ├─ Success: WalletDeductedEvent 발행
    │          → DeductWalletResult.success()
    │          → PaymentCreatedResult(status=PENDING)
    │
    └─ Failure: DeductWalletResult.insufficientBalance(walletInfo)
               → PaymentCreatedResult.insufficientWalletBalance(walletInfo)

[별도 트랜잭션]
WalletDeductedEventHandler
    ↓ @ApplicationModuleListener
payment.markAsPaid()
    ↓
PaymentPaidEvent
```

### 왜 이 설계인가?

#### 장점

1. **즉각적 피드백**: 잔액 부족 시 API 응답에 충전 페이지 URL 포함
2. **Result 패턴**: 잔액 부족은 "예상 가능한 비즈니스 상황"이므로 예외가 아닌 Result로 처리
3. **Aggregate 분리**: Payment가 Wallet 도메인 객체를 직접 참조하지 않음
4. **트랜잭션 분리**: Wallet 차감과 Payment PAID 상태 변경은 별도 트랜잭션

#### 단점 (트레이드오프)

1. **동기 호출 구간 존재**: CreatePaymentService → DeductWalletUseCase
2. **MSA 전환 시 Saga 필요**: 분산 트랜잭션으로 변경 필요

---

## 구현: Hexagonal Architecture 적용

### 1. Wallet 도메인 모델 (Domain Layer)

```java
public class Wallet extends BaseDomainModel {

    private static final Money MINIMUM_CHARGE_AMOUNT = Money.of(1000);

    private final Long memberId;
    private Money balance;

    public static Wallet create(Long memberId, Money balance) {
        return new Wallet(null, memberId, balance);
    }

    public void charge(Money amount) {
        if (amount.isLessThan(MINIMUM_CHARGE_AMOUNT)) {
            throw new WalletException(CHARGE_AMOUNT_BELOW_MINIMUM);
        }
        balance = balance.plus(amount);
    }

    public void deductForPayment(Money amount) {
        if (balance.isLessThan(amount)) {
            throw new WalletException(INSUFFICIENT_BALANCE);
        }
        balance = balance.minus(amount);
    }

    public void restoreForCancel(Money amount) {
        if (amount.isLessThanOrEqual(Money.zero())) {
            throw new WalletException(INVALID_AMOUNT);
        }
        balance = balance.plus(amount);
    }

    // Snapshot 패턴
    public WalletSnapshot snapshot() {
        return new WalletSnapshot(getId(), memberId, balance);
    }
}
```

**Rich Domain Model:** 비즈니스 규칙(최소 충전 금액, 잔액 검증)을 도메인 객체가 직접 수행합니다.

### 2. Application Layer: Port & UseCase

#### Inbound Port (Application → Domain)

```java
public interface DeductWalletUseCase {
    DeductWalletResult deductForPayment(DeductWalletCommand command);
}

public record DeductWalletCommand(
    Long memberId,
    Long paymentId,
    Long orderId,
    Money amount
) {}

public sealed interface DeductWalletResult {

    record Success(Long walletId, Money balanceAfter) implements DeductWalletResult {}

    record InsufficientBalance(
        Long walletId,
        Money required,
        Money current
    ) implements DeductWalletResult {}

    static DeductWalletResult success(Long walletId, Money balance) {
        return new Success(walletId, balance);
    }

    static DeductWalletResult insufficientBalance(Long walletId, Money required, Money current) {
        return new InsufficientBalance(walletId, required, current);
    }
}
```

**Result 패턴:** 예외가 아닌 명시적 타입으로 성공/실패를 표현합니다.

#### Outbound Port (Domain → Infrastructure)

```java
public interface WalletRepository {
    Optional<Wallet> findByMemberId(Long memberId);
    Wallet save(Wallet wallet);
}

public interface WalletHistoryRepository {
    void recordTransaction(
        Long walletId,
        TransactionType type,
        Money amount,
        Money balanceAfter,
        ReferenceType referenceType,
        Long referenceId
    );
    boolean existsByReferenceIdAndReferenceType(Long referenceId, ReferenceType type);
}
```

### 3. WalletPaymentService: Use Case 구현

```java
@Service
@RequiredArgsConstructor
public class WalletPaymentService implements DeductWalletUseCase {

    private final WalletRepository walletRepository;
    private final WalletHistoryRepository historyRepository;
    private final EventPublisher eventPublisher;

    @Transactional
    @Override
    public DeductWalletResult deductForPayment(DeductWalletCommand command) {
        // 1. 중복 거래 방지
        if (historyRepository.existsByReferenceIdAndReferenceType(
            command.orderId(), ReferenceType.PAYMENT)) {
            throw new WalletException(DUPLICATED_TRANSACTION);
        }

        // 2. 지갑 조회
        Wallet wallet = walletRepository.findByMemberId(command.memberId())
            .orElseThrow(() -> new WalletException(WALLET_NOT_FOUND));

        // 3. 잔액 차감 시도
        try {
            wallet.deductForPayment(command.amount());
        } catch (WalletException e) {
            if (e.getErrorCode() == INSUFFICIENT_BALANCE) {
                return DeductWalletResult.insufficientBalance(
                    wallet.getId(),
                    command.amount(),
                    wallet.getBalance()
                );
            }
            throw e;
        }

        // 4. 저장 & 이력 기록
        Wallet savedWallet = walletRepository.save(wallet);
        historyRepository.recordTransaction(
            savedWallet.getId(),
            TransactionType.ORDER_DEDUCT,
            command.amount(),
            savedWallet.getBalance(),
            ReferenceType.PAYMENT,
            command.orderId()
        );

        // 5. 이벤트 발행 (비동기)
        eventPublisher.publish(new WalletDeductedEvent(
            savedWallet.getId(),
            command.memberId(),
            command.paymentId(),
            command.orderId(),
            command.amount(),
            LocalDateTime.now()
        ));

        return DeductWalletResult.success(savedWallet.getId(), savedWallet.getBalance());
    }
}
```

### 4. Payment와 통합: CreatePaymentService

```java
@Service
@RequiredArgsConstructor
public class CreatePaymentService implements CreatePaymentUseCase {

    private final DeductWalletUseCase deductWalletUseCase;
    private final PaymentRepository paymentRepository;

    @Transactional
    @Override
    public PaymentCreatedResult createPayment(CreatePaymentCommand command) {
        // ...Payment 생성 로직

        if (command.paymentType() == PaymentType.WALLET) {
            DeductWalletResult result = deductWalletUseCase.deductForPayment(
                new DeductWalletCommand(
                    command.memberId(),
                    payment.getId(),
                    command.orderId(),
                    command.amount()
                )
            );

            return switch (result) {
                case DeductWalletResult.Success success ->
                    PaymentCreatedResult.pending(payment.getId());

                case DeductWalletResult.InsufficientBalance insufficient ->
                    PaymentCreatedResult.insufficientWalletBalance(
                        new WalletInfo(
                            insufficient.walletId(),
                            insufficient.required(),
                            insufficient.current()
                        )
                    );
            };
        }

        // 다른 결제 타입 처리...
    }
}
```

**핵심:**
- Payment는 Wallet의 구체 타입(Wallet 도메인 객체)을 모름
- DeductWalletUseCase 인터페이스만 의존
- Result 패턴으로 잔액 부족 상황 처리

### 5. 이벤트 핸들러: Payment 상태 변경

```java
@Component
@RequiredArgsConstructor
public class WalletDeductedEventHandler {

    private final PaymentRepository paymentRepository;

    @ApplicationModuleListener  // Spring Modulith
    public void handle(WalletDeductedEvent event) {
        Payment payment = paymentRepository.findById(event.paymentId())
            .orElseThrow(() -> new PaymentException(PAYMENT_NOT_FOUND));

        payment.markAsPaid(
            "wallet-payment",
            "N/A",
            "wallet-txn-" + event.walletId(),
            event.deductedAt()
        );

        paymentRepository.save(payment);
    }
}
```

**별도 트랜잭션:** Wallet 차감 트랜잭션 커밋 후 비동기로 실행됩니다.

---

## Adapter Layer: JPA & Web

### 1. JPA Entity (Optimistic Locking)

```java
@Entity
@Table(name = "wallets")
@NoArgsConstructor(access = PROTECTED)
public class JpaWallet {

    @Id
    @GeneratedValue(strategy = IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private Long memberId;

    @Column(nullable = false, precision = 19, scale = 2)
    private BigDecimal balance;

    @Version  // 낙관적 락
    private Long version;

    public Wallet toDomain() {
        return Wallet.restore(new WalletSnapshot(
            id,
            memberId,
            Money.of(balance)
        ));
    }

    public static JpaWallet from(Wallet wallet) {
        JpaWallet entity = new JpaWallet();
        entity.id = wallet.getId();
        entity.memberId = wallet.getMemberId();
        entity.balance = wallet.getBalance().getAmount();
        return entity;
    }
}
```

**@Version:** 동시에 2개 결제가 들어올 때, 하나는 OptimisticLockException 발생 → 재시도

### 2. Repository Adapter

```java
@Component
@RequiredArgsConstructor
public class WalletRepositoryAdapter implements WalletRepository {

    private final JpaWalletRepository jpaRepository;

    @Override
    public Optional<Wallet> findByMemberId(Long memberId) {
        return jpaRepository.findByMemberId(memberId)
            .map(JpaWallet::toDomain);
    }

    @Override
    public Wallet save(Wallet wallet) {
        JpaWallet entity = JpaWallet.from(wallet);
        JpaWallet saved = jpaRepository.save(entity);
        return saved.toDomain();
    }
}
```

### 3. REST Controller

```java
@RestController
@RequestMapping("/api/v2/wallet")
@RequiredArgsConstructor
public class WalletController implements WalletV2Api {

    private final ChargeWalletUseCase chargeWalletUseCase;
    private final QueryWalletUseCase queryWalletUseCase;

    @PostMapping("/charge")
    public ResponseEntity<ChargeWalletResponse> charge(
        @AuthenticationPrincipal Long memberId,
        @RequestBody @Valid ChargeWalletRequest request
    ) {
        ChargeWalletResult result = chargeWalletUseCase.charge(
            new ChargeWalletCommand(
                memberId,
                request.amount(),
                request.tossPaymentKey()
            )
        );

        return ResponseEntity.ok(new ChargeWalletResponse(
            result.walletId(),
            result.balanceAfter()
        ));
    }

    @GetMapping("/balance")
    public ResponseEntity<WalletBalanceResponse> getBalance(
        @AuthenticationPrincipal Long memberId
    ) {
        WalletBalanceResult result = queryWalletUseCase.getBalance(memberId);
        return ResponseEntity.ok(new WalletBalanceResponse(
            result.walletId(),
            result.balance()
        ));
    }
}
```

---

## 테스트 전략

### 1. 도메인 테스트: WalletTest

```java
@Nested
@DisplayName("deductForPayment 메서드")
class DeductForPaymentTests {

    @Test
    @DisplayName("잔액이 충분하면 차감한다")
    void deduct_SufficientBalance_Success() {
        // given
        Wallet wallet = Wallet.create(1L, Money.of(10000));

        // when
        wallet.deductForPayment(Money.of(5000));

        // then
        assertThat(wallet.getBalance()).isEqualTo(Money.of(5000));
    }

    @Test
    @DisplayName("잔액이 부족하면 예외를 발생시킨다")
    void deduct_InsufficientBalance_ThrowsException() {
        // given
        Wallet wallet = Wallet.create(1L, Money.of(1000));

        // when & then
        assertThatThrownBy(() ->
            wallet.deductForPayment(Money.of(5000))
        ).isInstanceOf(WalletException.class)
          .hasFieldOrPropertyWithValue("errorCode", INSUFFICIENT_BALANCE);
    }
}
```

### 2. 서비스 테스트: WalletPaymentServiceTest

```java
@ExtendWith(MockitoExtension.class)
class WalletPaymentServiceTest {

    @Mock
    private WalletRepository walletRepository;
    @Mock
    private WalletHistoryRepository historyRepository;
    @Mock
    private EventPublisher eventPublisher;

    @InjectMocks
    private WalletPaymentService service;

    @Test
    void 잔액_부족_시_실패_결과_반환() {
        // given
        Wallet wallet = Wallet.create(1L, Money.of(1000));
        given(walletRepository.findByMemberId(1L))
            .willReturn(Optional.of(wallet));

        DeductWalletCommand command = new DeductWalletCommand(
            1L, 100L, 200L, Money.of(5000)
        );

        // when
        DeductWalletResult result = service.deductForPayment(command);

        // then
        assertThat(result).isInstanceOf(DeductWalletResult.InsufficientBalance.class);
        DeductWalletResult.InsufficientBalance insufficient =
            (DeductWalletResult.InsufficientBalance) result;
        assertThat(insufficient.required()).isEqualTo(Money.of(5000));
        assertThat(insufficient.current()).isEqualTo(Money.of(1000));

        verify(walletRepository, never()).save(any());
        verify(eventPublisher, never()).publish(any());
    }
}
```

### 3. 이벤트 핸들러 테스트

```java
@ExtendWith(MockitoExtension.class)
class WalletDeductedEventHandlerTest {

    @Mock
    private PaymentRepository paymentRepository;

    @InjectMocks
    private WalletDeductedEventHandler handler;

    @Test
    void 이벤트_수신_시_Payment를_PAID로_변경() {
        // given
        Payment payment = Payment.builder()
            .id(100L)
            .status(PaymentStatus.PENDING)
            .build();

        given(paymentRepository.findById(100L))
            .willReturn(Optional.of(payment));

        WalletDeductedEvent event = new WalletDeductedEvent(
            1L, 1L, 100L, 200L, Money.of(10000), LocalDateTime.now()
        );

        // when
        handler.handle(event);

        // then
        assertThat(payment.getStatus()).isEqualTo(PaymentStatus.PAID);
        verify(paymentRepository).save(payment);
    }
}
```

---

## 마무리

### 달성한 것

1. **Hexagonal Architecture**: Domain → Application → Adapter 계층 분리
2. **Aggregate 독립성**: Payment와 Wallet이 직접 참조 없이 통신
3. **즉각적 피드백**: 잔액 부족 시 API 응답에 충전 정보 포함
4. **Result 패턴**: 예외가 아닌 명시적 타입으로 비즈니스 상황 표현
5. **이벤트 기반**: Aggregate 간 결합도 최소화

### 교훈

- **Actor 기준 분석이 핵심**: "누가 이 기능을 호출하는가?"를 먼저 물어야 함
- **일반론보다 우리 요구사항**: 아키텍처 결정은 맥락에 따라 다르다
- **동기 vs 비동기는 트레이드오프**: 즉각적 피드백 vs 완전한 분리
- **Result 패턴 > 예외**: 예상 가능한 비즈니스 상황은 타입으로 표현

### 다음 단계

1. **통합 테스트**: 충전 → 결제 → 이벤트 → 상태 변경 E2E 시나리오
2. **Saga 패턴 준비**: MSA 전환 대비 보상 트랜잭션 설계
3. **모니터링**: Wallet 잔액 부족 빈도, 충전 전환율 추적

---

## 참고자료

- [Hexagonal Architecture - Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)
- [DDD Aggregate Pattern - Martin Fowler](https://martinfowler.com/bliki/DDD_Aggregate.html)
- [Spring Modulith Events](https://docs.spring.io/spring-modulith/reference/events.html)
- [Railway Oriented Programming - Scott Wlaschin](https://fsharpforfunandprofit.com/rop/)

---

**작성:** 2026년 2월 27일
**프로젝트:** Giftify Backend
**기술 스택:** Java 21, Spring Boot 3, Hexagonal Architecture, DDD, Event-Driven
