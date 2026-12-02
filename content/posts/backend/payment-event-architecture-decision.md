---
title: "Spring Modulith Event Publication Registry로 견고한 도메인 이벤트 아키텍처 구축하기"
summary: "모놀리식 아키텍처에서 마이크로서비스로 진화하는 과정에서 가장 먼저 마주하는 도전 과제 중 하나가 바로 \"어떻게 모듈 간 결합도를 낮추면서도 일관성 있는 통신을 보장할 것인가\"입니다. 이 글에서는 Giftify 결제 시스템을 리팩토링하면서 Spring Modulith의 Event Publication Registry를 활용해 at-least-once 전달 보장과 트랜잭션 격리를 동시에 달성한 과정을 공유합니다."
publishedAt: 2026-02-27
category: backend
tags: ["spring-modulith", "event-driven-architecture", "domain-events", "hexagonal-architecture", "payment-system", "event-sourcing", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-14-payment-event-architecture-decision.md"
---
모놀리식 아키텍처에서 마이크로서비스로 진화하는 과정에서 가장 먼저 마주하는 도전 과제 중 하나가 바로 "어떻게 모듈 간 결합도를 낮추면서도 일관성 있는 통신을 보장할 것인가"입니다. 이 글에서는 Giftify 결제 시스템을 리팩토링하면서 Spring Modulith의 Event Publication Registry를 활용해 at-least-once 전달 보장과 트랜잭션 격리를 동시에 달성한 과정을 공유합니다.

## 문제 상황: 이중 책임과 발행 누락 리스크

Payment 도메인은 두 가지 책임을 동시에 수행하고 있었습니다:

1. **감사 로그 기록**: `uncommittedHistory` 필드에 상태 변경 이력 누적
2. **BC 통신**: 다른 Bounded Context(Wallet, Settlement)로 이벤트 발행

문제는 이 두 가지가 서로 다른 생명주기를 가지지만, 서비스 레이어에서 수동으로 관리해야 한다는 점이었습니다:

```java
// ConfirmPaymentService.java
payment.markAsPaid(...);
paymentRepository.save(payment);  // 히스토리는 JPA로 자동 저장

// 그런데 이벤트 발행은 개발자가 직접...
eventPublisher.publish(new PaymentConfirmedEvent(...));  // 누락 가능성!
```

**핵심 문제**:
- 히스토리 저장과 이벤트 발행이 분리되어 일관성 보장 불가
- 이벤트 발행 누락 시 Settlement가 스냅샷을 생성하지 못함
- 발행은 했지만 리스너 실패 시 재시도 메커니즘 없음

## 첫 번째 착각: "Modulith는 리스너에만 관여한다"

초기에는 Spring Modulith가 단지 `@ApplicationModuleListener` 어노테이션이 붙은 리스너의 실행을 관리하는 정도라고 생각했습니다. 즉, 일반적인 `ApplicationEventPublisher.publish()`로 이벤트를 브로드캐스트하면, 리스너 내부에서 아웃박스 처리를 한다고 오해했죠.

**실제로는 완전히 달랐습니다.** Spring Modulith는 **이벤트 발행 시점 자체를 인터셉트**합니다.

### PersistentApplicationEventMulticaster의 역할

`spring-modulith-starter-jdbc` 의존성을 추가하면, Spring Boot의 기본 이벤트 멀티캐스터 `SimpleApplicationEventMulticaster`가 `PersistentApplicationEventMulticaster`로 교체됩니다. 이 멀티캐스터는 이벤트가 발행되는 순간 다음 작업을 자동으로 수행합니다:

```
eventPublisher.publish(PaymentConfirmedEvent)
  ↓
[PersistentApplicationEventMulticaster 인터셉션]
  ↓
1. @ApplicationModuleListener가 붙은 리스너 검색
   - PaymentHistoryEventListener
   - SettlementSnapshotListener
   - WalletChargeHandler
  ↓
2. 각 리스너마다 event_publication 테이블에 레코드 INSERT
   - listener_id: "payment.PaymentHistoryEventListener"
   - serialized_event: (직렬화된 PaymentConfirmedEvent)
   - publication_date: NOW()
   - completion_date: NULL
  ↓
3. 발행자 트랜잭션(TX-1) 커밋 시 모두 함께 커밋
  ↓
4. 리스너를 AFTER_COMMIT 시점에 별도 트랜잭션(TX-2)으로 실행
  ↓
5. 리스너 성공 시 completion_date 업데이트, 실패 시 NULL 유지
```

이 구조의 핵심은 **event_publication 테이블에 INSERT하는 작업이 발행자의 트랜잭션 내에서 일어난다**는 점입니다. 따라서:

- Payment 저장 실패 → event_publication 롤백 (이벤트 미발행)
- Payment 저장 성공 → event_publication도 커밋 (이벤트 발행 보장)

## Event Publication Registry의 동작 원리

### 트랜잭션 경계 분리

가장 중요한 설계 결정은 **발행자와 리스너를 별도 트랜잭션으로 격리**한 것입니다:

```
┌─────────────────────────────────────┐
│ TX-1: ConfirmPaymentService         │
├─────────────────────────────────────┤
│ 1. payment.markAsPaid()             │
│ 2. paymentRepository.save()         │
│ 3. eventPublisher.publish()         │
│    → event_publication INSERT       │
│ 4. TX-1 COMMIT                      │
└─────────────────────────────────────┘
           ↓ (커밋 완료 후)
┌─────────────────────────────────────┐
│ TX-2: PaymentHistoryEventListener   │
├─────────────────────────────────────┤
│ 1. historyRepository.save()         │
│ 2. TX-2 COMMIT                      │
│ 3. UPDATE event_publication SET     │
│    completion_date = NOW()          │
└─────────────────────────────────────┘
```

**격리의 효과**:
1. 리스너 실패가 발행자에 영향 없음 (이미 커밋됨)
2. 발행자가 먼저 커밋되므로 리스너는 항상 최신 데이터 조회 가능
3. 리스너 실패 시 event_publication의 completion_date=NULL로 재시도 대상 표시

### At-Least-Once 전달 보장

리스너가 실패해도 이벤트는 영구 저장되어 있으므로, `IncompleteEventRepublisher`가 주기적으로 미완료 이벤트를 재전달합니다:

```java
@Component
@RequiredArgsConstructor
public class IncompleteEventRepublisher {
    private final IncompleteEventPublications incompleteEvents;

    @Scheduled(fixedDelay = 60000)  // 1분마다
    public void republishIncompleteEvents() {
        incompleteEvents.resubmitIncompletePublicationsOlderThan(
            Duration.ofMinutes(1)
        );
    }
}
```

이 스케줄러는 다음 쿼리로 미완료 이벤트를 찾습니다:

```sql
SELECT * FROM event_publication
WHERE completion_date IS NULL
  AND publication_date < NOW() - INTERVAL 1 MINUTE
```

**중요**: at-least-once 보장은 **중복 전달을 허용**합니다. 따라서 리스너는 반드시 멱등성을 보장해야 합니다.

## 리스너 어노테이션 선택: 왜 @ApplicationModuleListener인가?

Spring에는 이벤트 리스너를 위한 3가지 어노테이션이 있습니다:

### 1. @EventListener (동기, 발행자 TX 내)

```java
@Component
public class SyncListener {
    @EventListener
    public void handle(PaymentConfirmedEvent event) {
        // 발행자의 트랜잭션 내에서 동기 실행
    }
}
```

**문제점**:
- 리스너 예외 → 발행자도 롤백
- 리스너가 느리면 발행자도 느려짐
- 아웃박스 없음

### 2. @TransactionalEventListener (AFTER_COMMIT, 아웃박스 없음)

```java
@Component
public class AfterCommitListener {
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void handle(PaymentConfirmedEvent event) {
        // TX-1 커밋 후 별도 TX-2에서 실행
    }
}
```

**문제점**:
- 리스너 실패 시 재시도 불가 (아웃박스 없음)
- 앱 재시작 시 미전달 이벤트 유실

### 3. @ApplicationModuleListener (AFTER_COMMIT + 아웃박스)

```java
@Component
public class ModulithListener {
    @ApplicationModuleListener
    public void handle(PaymentConfirmedEvent event) {
        // TX-1 커밋 후 + 아웃박스를 거쳐 실행
    }
}
```

**장점**:
- `@TransactionalEventListener(phase = AFTER_COMMIT)` 내장
- 아웃박스 + 자동 재시도
- 멱등성 기반 at-least-once 보장

**결론**: 중요한 도메인 이벤트는 `@ApplicationModuleListener`를 사용해야 합니다.

## 이벤트 구조 설계: 단일 vs 이중 이벤트

도메인 이벤트 설계에서 가장 고민한 부분은 "도메인 내부 이벤트와 BC 간 통신 이벤트를 분리할 것인가"였습니다.

### A안: 이벤트 분리 (도메인 순수성 우선)

```java
// Payment.java
public void markAsPaid(...) {
    this.status = PAID;
    // 도메인 이벤트만 등록 (paymentId, orderId만 포함)
    registerEvent(new PaymentPaidDomainEvent(getId(), orderId));
}

// ConfirmPaymentService.java
savedPayment.pullEvents().forEach(eventPublisher::publish);  // 도메인 이벤트
eventPublisher.publish(new PaymentConfirmedEvent(...));      // BC 통신 이벤트 (수동)
```

**장점**:
- 도메인이 외부 구조(memberId, paymentType)를 알지 않음
- 이벤트 독립 진화 가능

**단점**:
- 이벤트 클래스 수 증가 (5-6개 신규)
- **발행 누락 리스크**: 개발자가 두 곳 모두 호출해야 함
- 유지보수 비용 증가

### B안: 단일 이벤트 재활용 (실용성 우선)

```java
// Payment.java
public void markAsPaid(...) {
    this.status = PAID;
    // 하나의 이벤트로 두 역할 모두 수행
    registerEvent(new PaymentConfirmedEvent(
        getId(), memberId, orderId, type, paidAmount, paidAt
    ));
}

// ConfirmPaymentService.java
savedPayment.pullEvents().forEach(eventPublisher::publish);  // 단일 발행 경로
```

**장점**:
- **발행 누락 불가**: 도메인 메서드 호출 → 자동 이벤트 등록
- 단순성: 서비스 레이어 간결
- 일관성 보장: 저장 시점에 함께 발행

**단점**:
- Payment가 memberId, type 등을 이벤트에 포함 (도메인 순수성 약화)

### 최종 선택: B안

**결정 근거**:
1. Payment는 이미 memberId, type을 자신의 상태로 보유하고 있음
2. "자기 데이터를 이벤트로 투영"하는 것이므로 실질적 문제 적음
3. 발행 누락 방지가 도메인 순수성보다 우선
4. 향후 Kafka 전환 시 `@Externalized` 어노테이션만 추가하면 됨

## 실제 코드베이스 구현

### 1. Payment 도메인 모델

```java
public class Payment extends BaseDomainModel {
    public void markAsPaid(String paymentKey, String approveCode,
                           String lastTransactionKey, LocalDateTime paidAt) {
        if (!PaymentEventType.PAID.canApply(this.status)) {
            throw new PaymentException(PaymentErrorCode.NOT_PAYABLE,
                "[Payment] 결제 완료 불가능한 상태입니다");
        }

        this.status = PaymentEventType.PAID.getResultStatus();
        this.paymentKey = paymentKey;
        this.approveCode = approveCode;
        this.lastTransactionKey = lastTransactionKey;
        this.paidAt = paidAt;

        // 이벤트 등록 (BaseDomainModel의 registerEvent)
        registerEvent(PaymentSucceededEvent.create(
            PaymentEventData.forSuccess(
                getId(), getOrderId(), getMemberId(), getOrderNumber(),
                getPaidAmount(), getMethod(), getType(),
                paymentKey, lastTransactionKey
            )
        ));
    }
}
```

도메인 모델은 Spring이나 JPA에 의존하지 않는 순수 Java 클래스입니다. `BaseDomainModel`의 `registerEvent()`를 통해 이벤트를 내부 리스트에 누적합니다.

### 2. Application Service

```java
@Service
@Transactional
public class ConfirmPaymentService implements ConfirmPaymentUseCase {
    private final PaymentRepository paymentRepository;
    private final PaymentGateway paymentGateway;
    private final EventPublisher eventPublisher;

    public ConfirmPaymentResult confirm(ConfirmPaymentCommand command) {
        Payment payment = paymentRepository.findById(command.paymentId())
            .orElseThrow(() -> new PaymentException(...));

        // PG 승인
        TossConfirmResult pgResult = paymentGateway.confirm(...);

        // 도메인 메서드 호출 (이벤트 자동 등록)
        payment.markAsPaid(
            encryptedPaymentKey,
            pgResult.approveNo(),
            pgResult.lastTransactionKey(),
            LocalDateTime.now()
        );

        // 저장 (TX-1 커밋 시 event_publication도 함께 커밋)
        Payment savedPayment = paymentRepository.save(payment);

        // 이벤트 발행 (Modulith이 아웃박스 생성)
        savedPayment.pullEvents().forEach(eventPublisher::publish);

        return ConfirmPaymentResult.success(savedPayment.getId());
    }
}
```

서비스 레이어는 단순히 `pullEvents()` + `forEach`만 호출합니다. 이벤트 등록은 도메인이, 아웃박스 기록은 Modulith가 자동으로 처리합니다.

### 3. Event Listeners

```java
@Component
@RequiredArgsConstructor
public class PaymentHistoryEventListener {
    private final JpaPaymentHistoryRepository historyRepository;

    @ApplicationModuleListener
    public void onPaymentSucceeded(PaymentSucceededEvent event) {
        saveHistory(event.data().paymentId(), event.data().orderNumber(),
            PaymentEventType.PAID, event.id(), toLocalDateTime(event.time()), null);
    }

    @ApplicationModuleListener
    public void onPaymentCanceled(PaymentCanceledEvent event) {
        saveHistory(event.data().paymentId(), event.data().orderNumber(),
            PaymentEventType.CANCELED, event.id(), toLocalDateTime(event.time()), null);
    }
}
```

리스너는 단순히 `@ApplicationModuleListener`만 붙이면 됩니다. 아웃박스, 재시도, 트랜잭션 격리는 모두 Modulith가 자동 처리합니다.

### 4. BC 간 이벤트 처리

```java
@Component
@RequiredArgsConstructor
public class OrderCancelEventHandler {
    private final PaymentRepository paymentRepository;
    private final EventPublisher eventPublisher;

    @ApplicationModuleListener
    public void handle(OrderCancelRequestedEvent event) {
        Payment payment = paymentRepository.findById(event.getPaymentId())
            .orElseThrow(...);

        payment.markAsPartiallyCanceled(
            event.getCancelAmount(),
            CancelType.REFUND,
            "주문 취소"
        );

        paymentRepository.save(payment);

        // 도메인 이벤트 발행
        payment.pullEvents().forEach(eventPublisher::publish);
    }
}
```

Order BC로부터 `OrderCancelRequestedEvent`를 수신하여 Payment를 취소 처리합니다. 이 역시 `@ApplicationModuleListener`로 at-least-once 보장을 받습니다.

## 멱등성 보장 전략

at-least-once 전달은 중복 전달을 허용하므로, 리스너는 반드시 멱등성을 보장해야 합니다. 실무에서 사용하는 3가지 패턴입니다:

### 패턴 1: UNIQUE 제약조건

```java
@Entity
@Table(uniqueConstraints = @UniqueConstraint(columnNames = "payment_id"))
public class PaymentSnapshot {
    private Long paymentId;  // UNIQUE
}
```

중복 이벤트 도착 시 UNIQUE 제약 위반이 발생하지만, 이를 무시하거나 UPDATE로 처리하면 멱등성이 보장됩니다.

### 패턴 2: 멱등성 키

```java
@Component
public class WalletChargeHandler {
    @ApplicationModuleListener
    public void handle(PaymentConfirmedEvent event) {
        String idempotencyKey = "wallet-charge-" + event.getPaymentId();
        chargeWalletUseCase.chargeWithIdempotency(
            event.getMemberId(),
            event.getPaidAmount(),
            idempotencyKey
        );
    }
}
```

외부 API 호출이나 복잡한 로직의 경우, 멱등성 키를 명시적으로 전달하여 중복 처리를 방지합니다.

### 패턴 3: 상태 확인

```java
public class SettlementItemService {
    public void initializeSettlementItem(InitializeSettlementItemCommand command) {
        // 이미 존재하면 무시
        if (settlementItemRepository.existsByFundingId(command.fundingId())) {
            return;
        }
        settlementItemRepository.save(...);
    }
}
```

가장 단순한 방법은 "이미 처리되었는가?"를 확인하는 것입니다.

## @Externalized를 통한 Kafka 전환 준비

현재는 모놀리스 환경이므로 RDBMS 아웃박스로 충분하지만, 향후 Settlement를 별도 서비스로 분리할 때를 대비해 `@Externalized` 어노테이션을 미리 준비했습니다:

```java
// 현재: 모놀리스 내부 통신
@Component
public class SettlementSnapshotListener {
    @ApplicationModuleListener
    public void handle(PaymentConfirmedEvent event) {
        snapshotRepository.save(...);
    }
}

// 향후: Kafka로 전환
@Externalized(namespace = "payment")  // Kafka 토픽 prefix
@Component
public class SettlementSnapshotListener {
    @ApplicationModuleListener  // 코드 변경 없음!
    public void handle(PaymentConfirmedEvent event) {
        snapshotRepository.save(...);
    }
}
```

`@Externalized`를 추가하면 Spring Modulith가 자동으로:
1. event_publication에 기록 (기존 동일)
2. Kafka 토픽으로도 포워딩 (신규)

Settlement 서비스는 Kafka Consumer Group으로 이벤트를 구독하면 됩니다. **이벤트 클래스 코드는 한 줄도 변경하지 않습니다.**

## 아키텍처 검토: Hexagonal Architecture 위반 사항

리팩토링 과정에서 Hexagonal Architecture 준수 여부를 점검했습니다. 주요 발견 사항:

### 문제 1: PaymentGateway 포트가 어댑터 타입 반환

```java
// application/outbound/PaymentGateway.java
public interface PaymentGateway {
    TossConfirmResult confirm(...);  // ← Toss 어댑터 타입!
    TossCancelResult cancel(...);    // ← 기술 중립성 위반
}
```

**문제**: 포트 인터페이스가 어댑터의 구체 타입을 반환하므로, Toss를 다른 PG로 교체하면 포트 인터페이스까지 수정해야 합니다.

**해결 방향**: `PgConfirmResult`, `PgCancelResult` 같은 기술 중립 record를 만들고, `TossPaymentsGatewayAdapter`에서 변환합니다.

### 문제 2: Inbound Adapter가 Outbound Adapter 직접 참조

```java
// PaymentHistoryEventListener.java
import app.giftify.payment.adapter.outbound.jpa.JpaPaymentHistoryRepository;
import app.giftify.payment.adapter.outbound.jpa.entity.JpaPaymentHistory;
```

Inbound adapter가 Application 계층을 우회하고 Outbound adapter에 직접 접근합니다. 이는 명백한 아키텍처 위반입니다.

**해결 방향**: `PaymentHistoryRepository` 포트 인터페이스를 Application 계층에 정의하고, Listener는 이 포트를 주입받습니다.

## 결론: 실용적 이벤트 아키텍처의 핵심 원칙

이번 리팩토링을 통해 얻은 핵심 원칙들입니다:

### 1. 도메인 순수성 vs 실용성의 균형

"도메인이 BC 구조를 알아야 하는가?"는 정답이 없는 질문입니다. 중요한 것은 **발행 누락을 방지하고, 일관성을 보장하는 것**이 더 높은 우선순위라는 판단입니다.

### 2. 트랜잭션 격리로 장애 전파 차단

발행자와 리스너를 별도 트랜잭션으로 분리함으로써:
- 리스너 실패가 발행자에 영향 없음
- 발행자 커밋 후 리스너 시작으로 최신 데이터 보장

### 3. At-Least-Once + 멱등성 = 견고함

재시도 메커니즘과 멱등성 보장을 조합하면, 네트워크 장애나 일시적 오류에도 결국 일관성에 도달합니다.

### 4. 진화 가능한 아키텍처

`@Externalized` 어노테이션 하나로 모놀리스에서 MSA로 전환 준비를 마칠 수 있습니다. 이벤트 클래스 코드는 변경하지 않습니다.

## 다음 단계

현재 Payment 도메인의 이벤트 아키텍처는 안정화되었지만, 몇 가지 후속 작업이 남아 있습니다:

1. **Payment 취소 흐름 보완**: `lastTransactionKey` 갱신 및 부분취소 지원 (Gap 분석 문서 참조)
2. **Hexagonal Architecture 위반 개선**: PaymentGateway 포트 중립화, Listener의 포트 의존성 정리
3. **멱등성 가이드라인 문서화**: 팀 전체가 멱등성 패턴을 일관되게 적용할 수 있도록

Spring Modulith의 Event Publication Registry는 "현재의 생산성(모놀리스의 장점)"과 "미래의 확장성(MSA 전환 용이성)"을 동시에 확보할 수 있는 훌륭한 도구입니다. 이벤트 기반 아키텍처를 고민 중이라면, 큰 투자 없이 시작할 수 있는 선택지로 추천합니다.
