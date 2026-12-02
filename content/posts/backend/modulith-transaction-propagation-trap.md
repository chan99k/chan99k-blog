---
title: "catch 블록이 예외를 잡았는데 왜 트랜잭션이 롤백되는가? @ApplicationModuleListener의 트랜잭션 전파 함정"
summary: "Spring Modulith 프로젝트에서 @ApplicationModuleListener 핸들러 안에서 예외를 catch하여 보상 이벤트를 발행했는데, 보상 이벤트가 DB에 저장되지 않고 무한 재시도에 빠졌습니다. 원인은 호출 대상 메서드의 @Transactional(REQUIRED)가 리스너의 REQUIRES_NEW 트랜잭션에 참여하여, 예외 발생 시 전체 트랜잭션을 rollback-only로 오염시킨 것이었습니다. 해결책은 호출 대상 메서드를 REQUIRES_NEW로 변경하여 트랜잭션을 분리하는 것이었습니다."
publishedAt: 2026-02-27
category: backend
tags: ["spring", "spring-modulith", "transaction-propagation", "requires-new", "rollback-only"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-11-modulith-transaction-propagation-trap.md"
---
## 요약

Spring Modulith 프로젝트에서 `@ApplicationModuleListener` 핸들러 안에서 예외를 catch하여 보상 이벤트를 발행했는데, 보상 이벤트가 DB에 저장되지 않고 무한 재시도에 빠졌습니다. 원인은 호출 대상 메서드의 `@Transactional(REQUIRED)`가 리스너의 `REQUIRES_NEW` 트랜잭션에 참여하여, 예외 발생 시 전체 트랜잭션을 rollback-only로 오염시킨 것이었습니다. 해결책은 호출 대상 메서드를 `REQUIRES_NEW`로 변경하여 트랜잭션을 분리하는 것이었습니다.

## 배경: "예외를 catch했는데 왜 이벤트가 저장되지 않는가?"

### 시스템 구조

Giftify의 정산 모듈이 `SettlementCreatedEvent`를 발행하면, 지갑 모듈이 `@ApplicationModuleListener`로 수신하여 판매자에게 정산금을 지급합니다.

```
[Settlement Module]
   └─ publish(SettlementCreatedEvent)
         ↓
[Wallet Module]
   └─ @ApplicationModuleListener
      ├─ payout() → 정산금 지급
      │   └─ 성공 시: WalletSettlementCompletedEvent 발행
      └─ catch (WalletException)
         └─ 실패 시: WalletSettlementFailedEvent 발행 (보상)
```

**요구사항:**
- 정산금 지급 성공 → 완료 이벤트 발행
- 정산금 지급 실패 (지갑 없음) → 실패 이벤트 발행 (Settlement이 보상 처리)
- Spring Modulith 아웃박스로 at-least-once 보장

### 발견된 문제

정산금 지급이 실패했을 때 (지갑이 없는 경우):

```java
@ApplicationModuleListener
public void handle(SettlementCreatedEvent event) {
    try {
        settlementPayoutUseCase.payout(command);  // WalletException 발생!
        eventPublisher.publish(new WalletSettlementCompletedEvent(...));
    } catch (WalletException e) {
        log.error("정산 지급 실패. settlementId={}", event.getSettlementId());
        eventPublisher.publish(new WalletSettlementFailedEvent(...));  // 보상 이벤트
        // 예외를 삼킴 (Modulith가 재시도하지 않도록)
    }
}
```

**예상 동작:**
1. `payout()` 실패 → `WalletException` 발생
2. catch 블록에서 `WalletSettlementFailedEvent` 발행
3. 이벤트 DB 저장
4. Settlement이 이벤트 수신 → 보상 처리

**실제 동작:**
1. `payout()` 실패 → `WalletException` 발생
2. catch 블록에서 `WalletSettlementFailedEvent` 발행
3. **DB INSERT 실행되지만 롤백됨!**
4. `UnexpectedRollbackException` 발생
5. Modulith가 원래 이벤트를 재시도 → 무한 루프!

## 발견 과정: JAR 파일에서 어노테이션 정의 추출

### Q1: @ApplicationModuleListener의 트랜잭션 전파는?

PR 리뷰 중에 리스너의 catch 블록에서 보상 이벤트를 발행하는 패턴이 눈에 띄었습니다. `@ApplicationModuleListener`가 내부적으로 어떤 트랜잭션 전파를 사용하는지 확인이 필요했습니다.

Spring Modulith 1.3.1의 JAR 파일에서 어노테이션 소스를 직접 추출했습니다:

```bash
jar xf spring-modulith-events-api-1.3.1-sources.jar \
  org/springframework/modulith/events/ApplicationModuleListener.java
```

**결과:**
```java
@Async
@Transactional(propagation = Propagation.REQUIRES_NEW)
@TransactionalEventListener
public @interface ApplicationModuleListener { ... }
```

**핵심:**
- `@ApplicationModuleListener`는 `REQUIRES_NEW` 트랜잭션을 생성
- 핸들러 메서드 전체가 하나의 독립 트랜잭션(TX-A) 안에서 실행

### Q2: payout()의 트랜잭션 전파 문제 식별

```java
// WalletSettlementService.java
@Override
@Transactional  // 기본값 REQUIRED
public void payout(SettlementPayoutCommand command) {
    Wallet wallet = resolveWallet(command);  // WalletException 발생 가능!
    // ...
}

private Wallet resolveWallet(SettlementPayoutCommand command) {
    return walletRepository.findByMemberId(command.sellerId())
        .orElseThrow(() -> new WalletException(
            WalletErrorCode.WALLET_NOT_FOUND,
            "지갑 미존재. sellerId=" + command.sellerId()
        ));
}
```

**문제:**
- `payout()`은 `@Transactional(REQUIRED)` (기본값)
- `REQUIRED`는 기존 트랜잭션이 있으면 참여
- 즉, `payout()`은 리스너의 `REQUIRES_NEW` 트랜잭션(TX-A)에 합류

**트랜잭션 오염 흐름:**

```
handle() --- TX-A (REQUIRES_NEW) ---------------------------+
  |                                                          |
  +-- payout() --- TX-A에 참여 (REQUIRED) --+               |
  |    resolveWallet()                       |               |
  |    -> WalletException 발생!              |               |
  |                                          |               |
  |    Spring @Transactional 프록시:         |               |
  |    * TX-A를 rollback-only로 마킹 *      |               |
  |    예외를 re-throw                  ----+               |
  |                                                          |
  +-- catch (WalletException e)                              |
  |    eventPublisher.publish(FailedEvent)                   |
  |    -> DB INSERT 실행되지만...                            |
  |       TX-A는 이미 rollback-only!                        |
  |                                                          |
  +-- TX-A COMMIT 시도                                       |
      -> UnexpectedRollbackException!                        |
      -> FailedEvent INSERT도 롤백                          |
      -> event_publication 완료 처리도 롤백                 |
      -> Modulith가 재시도 -> 같은 실패 반복 (무한 루프)    |
      ------------------------------------------------------|
```

### Q3: "예외를 catch했는데 왜 롤백되는가?"

핵심 오해: **"catch 블록이 예외를 잡았으니 트랜잭션은 안전하다"**

**진실:**
- `@Transactional` 프록시는 **메서드 실행 후** AOP로 동작
- 예외가 발생하면 프록시가 트랜잭션을 rollback-only로 마킹
- 이 마킹은 **되돌릴 수 없음**
- catch 블록은 예외의 전파만 막을 뿐, 트랜잭션 오염은 막지 못함

**코드 흐름 상세:**

```java
// 1. 리스너 호출
@ApplicationModuleListener  // TX-A (REQUIRES_NEW) 시작
public void handle(SettlementCreatedEvent event) {
    try {
        // 2. payout() 호출
        settlementPayoutUseCase.payout(command);
    } catch (WalletException e) {
        // 5. catch 블록 실행 (하지만 이미 늦음!)
        eventPublisher.publish(new WalletSettlementFailedEvent(...));
    }
}
// 6. TX-A 커밋 시도 -> UnexpectedRollbackException

// 3. payout() 실행
@Transactional(REQUIRED)  // TX-A에 참여
public void payout(SettlementPayoutCommand command) {
    Wallet wallet = resolveWallet(command);  // 4. WalletException 발생!
}
// 프록시가 예외 감지 -> TX-A를 rollback-only로 마킹 -> 예외 re-throw
```

**타임라인:**
1. TX-A 시작 (`@ApplicationModuleListener`)
2. `payout()` 호출 (TX-A에 참여)
3. `WalletException` 발생
4. **프록시가 TX-A를 rollback-only로 마킹** ← 여기서 게임 끝!
5. catch 블록 실행 (보상 이벤트 INSERT)
6. TX-A 커밋 시도 → `UnexpectedRollbackException` → 모든 변경사항 롤백

### Q4: 영구 실패와 일시 실패의 비대칭

리스너는 두 가지 실패를 구분하려고 했습니다:

| 실패 유형 | 예외 | 의도한 동작 | 실제 동작 |
|----------|------|------------|----------|
| 영구 실패 | `WalletException` | 보상 이벤트 발행 + 완료 처리 | 재시도 (무한 루프) |
| 일시 실패 | `RuntimeException` | 재시도 | 재시도 (의도대로) |

**문제:** 트랜잭션 오염 때문에 영구 실패가 일시 실패처럼 동작합니다.

## 해결 과정: REQUIRES_NEW로 트랜잭션 분리

### 해결 방안 비교

| 방안 | 장점 | 단점 |
|------|------|------|
| 1. 예외를 catch하지 않음 | 간단 | 영구 실패도 재시도됨 |
| 2. catch에서 별도 TX로 이벤트 저장 | 복잡 | 코드 중복, 의도 불명확 |
| 3. payout()을 REQUIRES_NEW로 변경 | 명확, 트랜잭션 분리 | 없음 |

**선택:** 방안 3 - `payout()`을 `REQUIRES_NEW`로 변경

### 수정 코드

**Before:**
```java
@Service
@RequiredArgsConstructor
public class WalletSettlementService implements SettlementPayoutUseCase {

    @Override
    @Transactional  // 기본값 REQUIRED -> 리스너 TX에 참여 (문제!)
    public void payout(SettlementPayoutCommand command) {
        // 멱등성 체크
        if (historyRepository.existsByReferenceIdAndReferenceType(
            command.referenceId(), ReferenceType.SETTLEMENT
        )) {
            return;
        }

        Wallet wallet = resolveWallet(command);  // WalletException 발생 가능
        // ...
    }
}
```

**After:**
```java
@Service
@RequiredArgsConstructor
public class WalletSettlementService implements SettlementPayoutUseCase {

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)  // 별도 TX 생성!
    public void payout(SettlementPayoutCommand command) {
        // 멱등성 체크
        if (historyRepository.existsByReferenceIdAndReferenceType(
            command.referenceId(), ReferenceType.SETTLEMENT
        )) {
            return;
        }

        Wallet wallet = resolveWallet(command);  // WalletException 발생 가능
        // ...
    }
}
```

### 수정 후 트랜잭션 흐름

```
handle() --- TX-A (REQUIRES_NEW) ---------------------------+
  |                                                          |
  +-- payout() --- TX-B (REQUIRES_NEW, 별도!) --+           |
  |    resolveWallet()                           |           |
  |    -> WalletException 발생!                  |           |
  |    * TX-B만 rollback-only *                  |           |
  |    TX-B ROLLBACK (payout 변경분만)      ----+           |
  |    예외를 re-throw                                       |
  |                                                          |
  +-- catch (WalletException e)                              |
  |    eventPublisher.publish(FailedEvent)                   |
  |    -> TX-A는 깨끗! 정상적으로 INSERT                    |
  |                                                          |
  +-- TX-A COMMIT (성공) -----------------------------------+
      -> FailedEvent 정상 저장
      -> event_publication 완료 처리
      -> Modulith 재시도 안 함 -> 정상 종료
```

**핵심 차이:**
- `payout()`이 TX-B (별도 트랜잭션)를 생성
- TX-B에서 예외 발생 → TX-B만 rollback-only
- TX-A는 깨끗한 상태 유지
- catch 블록의 INSERT가 TX-A에서 정상 실행
- TX-A 커밋 성공 → 보상 이벤트 저장됨

## 결과: 보상 이벤트가 정상적으로 저장되고 무한 재시도 해결

### 달성한 것

**1. 영구 실패와 일시 실패의 올바른 구분**

| 실패 유형 | 예외 | Before | After |
|----------|------|--------|-------|
| 영구 실패 | `WalletException` | 재시도 (무한 루프) | 보상 이벤트 발행 + 완료 처리 |
| 일시 실패 | `RuntimeException` | 재시도 | 재시도 |

**2. 트랜잭션 오염 방지**

```
Before: payout() REQUIRED -> 리스너 TX에 참여 -> TX 오염 -> 보상 이벤트 롤백
After:  payout() REQUIRES_NEW -> 별도 TX 생성 -> TX 분리 -> 보상 이벤트 저장 성공
```

**3. 멱등성 보장 유지**

```java
@Override
@Transactional(propagation = Propagation.REQUIRES_NEW)
public void payout(SettlementPayoutCommand command) {
    // 1. 멱등성 체크 (referenceId 기반)
    if (historyRepository
        .existsByReferenceIdAndReferenceType(command.referenceId(), ReferenceType.SETTLEMENT)
    ) {
        log.info("[WalletSettlementService] 중복 정산 지급 무시. settlementId={}", command.settlementId());
        return;
    }

    // 2. 비즈니스 로직
    Wallet wallet = resolveWallet(command);
    if (command.amount().isPositive()) {
        wallet.charge(command.amount());
    } else {
        wallet.deductForPayment(command.amount().abs());
    }

    walletRepository.save(wallet);

    // 3. 히스토리 기록 (멱등성 키로 사용)
    historyRepository.recordTransaction(
        wallet.getId(),
        command.amount().isPositive() ? TransactionType.SETTLEMENT_PAYOUT : TransactionType.SETTLEMENT_CLAWBACK,
        command.amount().abs(),
        wallet.getBalance(),
        ReferenceType.SETTLEMENT,
        command.referenceId()
    );
}
```

**4. 정산 보상 흐름 완성**

```
[Settlement] create settlement
    ↓ publish(SettlementCreatedEvent)
[Wallet] payout()
    ├─ 성공 → WalletSettlementCompletedEvent → Settlement: markAsCompleted()
    └─ 실패 → WalletSettlementFailedEvent → Settlement: markAsFailed()
```

## 마무리: catch 블록보다 트랜잭션 프록시가 먼저다

### 핵심 교훈

**1. "예외를 catch했으니 안전하다"는 착각**

```java
try {
    service.method();  // @Transactional 프록시가 여기서 TX를 마킹!
} catch (Exception e) {
    // 여기서 아무리 복구 작업을 해도, TX는 이미 오염됨
}
```

**2. @ApplicationModuleListener 안에서 호출하는 메서드는 REQUIRES_NEW**

| 호출 대상 | 전파 전략 | 결과 |
|----------|----------|------|
| `@Transactional` (기본 REQUIRED) | 리스너 TX에 참여 | 예외 시 전체 롤백 |
| `@Transactional(REQUIRES_NEW)` | 별도 TX 생성 | 예외 시 독립 롤백 |

**3. 합성 어노테이션의 숨겨진 동작 확인**

- `@ApplicationModuleListener`가 무엇의 합성인지 JAR 파일에서 직접 확인
- 문서에 없는 동작은 소스코드가 진실
- 트랜잭션 전파 전략의 상호작용은 직접 분석 필요

**4. Spring Modulith의 재시도 메커니즘**

```
event_publication 테이블:
- 이벤트 발행 시 INSERT
- 리스너 성공 시 completion_date 업데이트
- 리스너 실패 시 completion_date NULL 유지
- IncompleteEventRepublisher가 주기적으로 미완료 이벤트 재시도
```

**문제 상황:**
- TX 오염 → event_publication INSERT도 롤백
- 원래 이벤트가 미완료 상태로 남음 → 재시도
- 영구 실패인데도 계속 재시도 (무한 루프)

**해결 후:**
- payout() TX 분리 → event_publication은 정상 INSERT
- 원래 이벤트는 completion_date 업데이트 (완료 처리)
- 보상 이벤트는 별도 이벤트로 전파 → Settlement가 보상 처리

### 다른 개발자에게

이 문제를 만나면 다음 체크리스트를 확인하세요:

**1. 리스너 안에서 호출하는 서비스 메서드 확인**
```java
@ApplicationModuleListener
void handle(Event event) {
    service.method();  // <- 이 메서드의 @Transactional 전파 전략 확인!
}
```

**2. 예외를 catch하는 패턴 확인**
```java
try {
    service.method();
} catch (SomeException e) {
    // 여기서 DB 작업을 하는가? -> TX 오염 가능성!
}
```

**3. 영구 실패와 일시 실패 구분**
```java
catch (PermanentException e) {
    // 보상 이벤트 발행 -> TX가 깨끗해야 함
}
catch (TemporaryException e) {
    // 재시도를 위해 예외 re-throw
}
```

**4. 트랜잭션 전파 전략 선택**
```java
// 리스너 TX에 참여해도 되는 경우 (드물음)
@Transactional(REQUIRED)

// 리스너 TX와 분리해야 하는 경우 (대부분)
@Transactional(REQUIRES_NEW)
```

그리고 한 가지 더: **"이 코드가 프록시를 거치면 어떻게 동작할까?"를 항상 생각하세요.** AOP는 메서드 실행 전후에 로직을 끼워넣습니다. 예외가 발생한 시점에 이미 프록시가 트랜잭션을 마킹했을 수 있습니다.

## 참고 자료

### Spring Transaction Propagation
- Spring Framework Transaction Management: https://docs.spring.io/spring-framework/reference/data-access/transaction.html
- Transaction Propagation Types: https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html
- UnexpectedRollbackException Handling: https://www.baeldung.com/spring-unexpected-rollback-exception

### Spring Modulith
- Spring Modulith Events: https://docs.spring.io/spring-modulith/reference/events.html
- @ApplicationModuleListener: https://docs.spring.io/spring-modulith/reference/events.html#application-module-listener
- Event Publication: https://docs.spring.io/spring-modulith/reference/events.html#event-publication

### 실무 아티클
- Ben Northrop - UnexpectedRollbackException: https://www.bennorthrop.com/Essays/2019/unexpectedrollbackexception-and-spring-transaction-management.php
- Spring Modulith Hidden Trap: https://prestigegodson.medium.com/the-hidden-trap-in-spring-moduliths-event-retry-mechanism-5135ddd81158
- Spring Modulith Issue #796 (Event Lifecycle): https://github.com/spring-projects/spring-modulith/issues/796

### Spring Framework 소스코드
- Spring Modulith Issue #80 (@ApplicationModuleListener 정의): https://github.com/spring-projects-experimental/spring-modulith/issues/80
- AbstractPlatformTransactionManager: https://github.com/spring-projects/spring-framework/blob/main/spring-tx/src/main/java/org/springframework/transaction/support/AbstractPlatformTransactionManager.java

### 프로젝트
- Giftify 백엔드: https://github.com/team201/giftify-be (비공개)
- WalletSettlementService: `bc/core/src/main/java/app/giftify/wallet/application/WalletSettlementService.java`
- SettlementCreatedEventListener: `bc/core/src/main/java/app/giftify/wallet/adapter/inbound/event/SettlementCreatedEventListener.java`
