---
title: "@TransactionalEventListener의 함정: HTTP 500 응답인데 DB는 커밋되는 불일치 문제 해결"
summary: "Spring Modulith 프로젝트에서 @TransactionalEventListener(AFTER_COMMIT) 리스너의 예외가 HTTP 응답에 전파되어, \"DB는 커밋되었는데 클라이언트는 500 에러를 받는\" 불일치 상태를 발견했습니다. Spring Framework 소스코드를 직접 확인한 결과, AFTER_COMMIT 리스너는 동기 실행되며 예외가 caller에 전파되지만 트랜잭션은 이미 커밋된 상태였습니다. 해결책은 대부분의 후속 처리 리스너를 @ApplicationModuleListener로 전환하여 비동기 격리하는..."
publishedAt: 2026-02-27
category: backend
tags: ["spring", "spring-modulith", "transactional-event-listener", "transaction", "event-driven"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-10-spring-modulith-event-pitfalls.md"
---
## 요약

Spring Modulith 프로젝트에서 `@TransactionalEventListener(AFTER_COMMIT)` 리스너의 예외가 HTTP 응답에 전파되어, "DB는 커밋되었는데 클라이언트는 500 에러를 받는" 불일치 상태를 발견했습니다. Spring Framework 소스코드를 직접 확인한 결과, AFTER_COMMIT 리스너는 동기 실행되며 예외가 caller에 전파되지만 트랜잭션은 이미 커밋된 상태였습니다. 해결책은 대부분의 후속 처리 리스너를 `@ApplicationModuleListener`로 전환하여 비동기 격리하는 것이었습니다.

## 배경: "회원 가입이 성공했는데 500 에러가 반환된다?"

### 발견의 계기

Giftify 프로젝트의 회원 가입 API를 테스트하던 중 이상한 현상을 발견했습니다.

```
POST /api/v2/auth/login
{
  "idToken": "..."
}

→ HTTP 500 Internal Server Error
→ DB: members 테이블에 회원 데이터 존재!
```

클라이언트 입장에서는 "실패"이므로 재시도를 했고, 중복 가입 에러가 발생했습니다.

### 시스템 구조

Giftify는 Spring Modulith 기반의 이벤트 주도 아키텍처입니다.

```
[Member 생성] ──publish──> MemberSignedEvent
                              │
                 ┌────────────┼────────────┐
                 ▼            ▼            ▼
            [Wishlist]    [Cart]   [Product Replica]
             생성 실패!     생성      동기화
```

**문제 흐름:**
1. `POST /api/auth/login` → `MemberService.createMember()`
2. Member 저장 → TX 커밋 성공
3. `WishlistEventListener.handleMemberSigned()` 실행 (AFTER_COMMIT)
4. Wishlist 생성 실패 → 예외 발생!
5. 예외가 Controller로 전파
6. `@ExceptionHandler` → HTTP 500 응답
7. 클라이언트: "실패했구나" → 재시도 → 중복 가입 시도

**불일치:**
- DB: 회원 생성됨 (커밋 완료)
- HTTP: 500 에러 (클라이언트는 실패로 인식)

## 발견 과정: 이벤트 리스너 아키텍처 전수 조사

### Q1: Spring Modulith가 Saga Orchestrator처럼 보상을 자동으로 처리하는가?

처음에는 Spring Modulith가 분산 트랜잭션을 자동으로 조율해주는 것으로 오해했습니다. 코드베이스를 탐색한 결과:

- Modulith는 **Choreography** 패턴 (각자 이벤트 받아서 처리)
- **아웃박스 패턴**으로 "이벤트가 반드시 전달됨" 보장
- **재시도 메커니즘** (60초 주기) 제공
- 하지만 **보상 로직**은 개발자가 직접 구현해야 함

**핵심:** Modulith는 "전달 보장"만 하고, 비즈니스 로직은 개발자 몫!

### Q2: 코드베이스의 이벤트 리스너 분류

코드베이스의 모든 이벤트 리스너를 분류했습니다.

| 유형 | 어노테이션 | 실행 방식 | 예외 시 HTTP 영향 | 예외 시 TX 상태 |
|------|----------|----------|------------------|----------------|
| **유형 1** | `@EventListener` | 동기, 같은 TX | O 전파 | 롤백 |
| **유형 2** | `@TransactionalEventListener(AFTER_COMMIT)` | 동기, 별도 TX | O 전파 | 이미 커밋됨 |
| **유형 3** | `@ApplicationModuleListener` | 비동기, 별도 스레드 | X 격리 | 이미 커밋됨 |

**유형 1 (일관적):**
```java
@EventListener
void handle(WalletDeductedEvent event) {
    // 원래 TX와 같은 트랜잭션
    // 예외 시: TX 롤백 + HTTP 500
    // 결과: 둘 다 실패 (일관적)
}
```

**유형 2 (불일치!):**
```java
@TransactionalEventListener(AFTER_COMMIT)
void handleMemberSigned(MemberSignedEvent event) {
    // 원래 TX는 이미 커밋됨
    // 예외 시: HTTP 500 (예외 전파)
    // 결과: DB는 성공, HTTP는 실패 (불일치!)
}
```

**유형 3 (일관적):**
```java
@ApplicationModuleListener
void onPaymentSucceeded(PaymentSucceededEvent event) {
    // 비동기, 별도 스레드
    // 예외 시: HTTP에 영향 없음
    // 결과: HTTP 200 + 아웃박스 재시도 (일관적)
}
```

**분류 결과:**

| 리스너 | 유형 | 개수 |
|--------|------|------|
| `PaymentHistoryEventListener` | 유형 3 | 6개 |
| `WishlistEventListener` | 유형 2 (문제!) | 6개 |
| `MemberReplicaEventListener` | 유형 2 (문제!) | 2개 |
| `SettlementSnapshotEventListener` | 유형 2 (문제!) | 3개 |
| `WalletDeductedEventHandler` | 유형 1 | 1개 |

**결론:** 유형 2 리스너 11개가 잠재적 불일치 위험!

### Q3: Spring Framework 소스코드 확인

`@TransactionalEventListener(AFTER_COMMIT)`의 동작을 Spring Framework 소스코드에서 직접 확인했습니다.

```java
// AbstractPlatformTransactionManager.java
private void processCommit(DefaultTransactionStatus status) throws TransactionException {
    try {
        // ...
        doCommit(status);  // DB 커밋!
        // ...
        try {
            triggerAfterCommit(status);  // 예외 발생 시 caller에 전파!
        }
        finally {
            triggerAfterCompletion(status, TransactionSynchronization.STATUS_COMMITTED);
        }
    }
    catch (TransactionException ex) {
        rollbackOnException(status, ex);
        throw ex;
    }
}
```

**소스코드 주석:**
> "Trigger afterCommit callbacks, with an exception thrown there propagated to callers but the transaction still considered as committed."

**핵심:**
- `doCommit()` → DB 커밋 완료
- `triggerAfterCommit()` → AFTER_COMMIT 리스너 실행
- 리스너 예외 → caller에 전파되지만 TX는 이미 커밋된 것으로 간주

```
[Controller]
    ↓ createMember()
[MemberService]
    ↓ publishEvent(MemberSignedEvent)
[TransactionManager]
    ↓ doCommit() ← DB 커밋!
    ↓ triggerAfterCommit() ← WishlistEventListener 실행
    ↓ 예외 발생!
[Controller]
    ← 예외 전파
    ← HTTP 500 응답

결과: DB는 커밋됨 + 클라이언트는 500 받음
```

## 해결 과정: @ApplicationModuleListener로 전환

### 해결 방안 비교

| 방안 | 장점 | 단점 |
|------|------|------|
| 1. 예외 무시 (try-catch) | 간단 | 실패 로그 누락, 디버깅 어려움 |
| 2. @EventListener로 변경 | 일관성 확보 | 모든 후속 처리가 실패 시 회원 생성 롤백 |
| 3. @ApplicationModuleListener로 변경 | HTTP 격리, 재시도 가능 | 비동기 이해 필요 |

**선택:** 방안 3 - @ApplicationModuleListener

### 전환 예시

**Before:**
```java
@Component
@RequiredArgsConstructor
public class WishlistEventListener {

    @TransactionalEventListener  // 동기, AFTER_COMMIT
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void handleMemberSigned(MemberSignedEvent event) {
        // Wishlist 생성 로직
        // 실패 시: HTTP 500 + 회원은 이미 생성됨 (불일치!)
    }
}
```

**After:**
```java
@Component
@RequiredArgsConstructor
public class WishlistEventListener {

    @ApplicationModuleListener  // 비동기, 별도 스레드
    public void handleMemberSigned(MemberSignedEvent event) {
        // Wishlist 생성 로직
        // 실패 시: HTTP 200 + 아웃박스 재시도 (일관적!)
    }
}
```

**변화:**
- 예외가 HTTP 응답에 영향을 주지 않음
- Spring Modulith 아웃박스가 자동 재시도
- 멱등성 보장 필요 (eventId 기반 중복 체크)

### 멱등성 보장

```java
@ApplicationModuleListener
public void handleMemberSigned(MemberSignedEvent event) {
    // 1. 멱등성 체크
    if (wishlistRepository.existsByMemberIdAndEventId(
        event.getMemberId(), event.getEventId()
    )) {
        log.info("[WishlistEventListener] 중복 이벤트 무시. memberId={}, eventId={}",
            event.getMemberId(), event.getEventId());
        return;  // 재시도 시 중복 처리 방지
    }

    // 2. 비즈니스 로직
    Wishlist wishlist = Wishlist.create(event.getMemberId(), event.getEventId());
    wishlistRepository.save(wishlist);

    log.info("[WishlistEventListener] Wishlist 생성 완료. memberId={}", event.getMemberId());
}
```

### 서버 분리 시 @Externalized 도입

향후 Settlement 서버 분리를 대비한 전환 로드맵도 설계했습니다.

```
Phase 1 (현재): 단일 JVM, @ApplicationModuleListener
Phase 2: Kafka 도입 + @Externalized 추가 (로컬 + Kafka 양쪽 전달)
Phase 3: settlement-server 분리, 로컬 리스너 제거
```

**Phase 2 예시:**
```java
@Externalized("settlement-created::#{#this.settlementId}")
public record SettlementCreatedEvent(
    Long settlementId,
    Long sellerId,
    Money totalAmount,
    String eventId
) { }
```

**필요한 변경:**
- `spring-modulith-events-kafka` 의존성 추가
- Kafka 연결 설정 (`application-dev.yml`, `application-prod.yml`)
- 이벤트에 `@Externalized` 추가

**장점:**
- 로컬 + Kafka 양쪽 전달 (검증 가능)
- 문제 시 `@Externalized`만 제거하면 원복
- JVM 경계를 넘는 이벤트 전달

## 결과: 일관성 확보 및 재시도 메커니즘 구축

### 달성한 것

**1. HTTP 응답과 DB 상태의 일관성 확보**

| Before | After |
|--------|-------|
| 회원 생성 성공 + Wishlist 실패 → HTTP 500 | 회원 생성 성공 + Wishlist 실패 → HTTP 200 + 재시도 |
| 클라이언트 재시도 → 중복 가입 에러 | 클라이언트 재시도 불필요, 서버가 자동 재시도 |

**2. 이벤트 리스너 표준화**

| 용도 | 어노테이션 | 예외 처리 |
|------|----------|-----------|
| 원래 작업과 함께 실패 | `@EventListener` | TX 롤백 |
| 독립적인 후속 처리 | `@ApplicationModuleListener` | 아웃박스 재시도 |

**3. 멱등성 보장**

```java
// eventId 기반 중복 체크 패턴 확립
if (repository.existsByEventId(event.getEventId())) {
    return;  // 재시도 시 무시
}
// 비즈니스 로직
repository.save(entity);
```

**4. 서버 분리 준비 완료**

```
Phase 1: 모놀리스 (현재)
Phase 2: Kafka 도입 (양쪽 전달, 검증)
Phase 3: 서버 분리 (로컬 리스너 제거)
```

## 마무리: "커밋 후 예외"의 위험성을 항상 인지하라

### 핵심 교훈

**1. @TransactionalEventListener(AFTER_COMMIT)의 함정**

```
+---------------------------+----------+----------+-------------------------+
| 어노테이션                | HTTP     | 원래 TX  | 결과                    |
|                           | 영향?    | 상태     |                         |
+---------------------------+----------+----------+-------------------------+
| @EventListener            | O 전파   | 롤백     | 일관적 (둘 다 실패)     |
| @TransactionalEventLstnr  | O 전파   | 커밋됨   | 불일치! (500인데        |
|  (AFTER_COMMIT, 동기)     |          |          |  데이터는 저장됨)       |
| @ApplicationModuleListnr  | X 격리   | 커밋됨   | 일관적 (200 + 재시도)   |
+---------------------------+----------+----------+-------------------------+
```

**2. 소스코드 확인의 중요성**

- 문서만 믿지 말고 프레임워크 소스코드를 직접 확인하라
- `AbstractPlatformTransactionManager.processCommit()` 주석이 핵심 힌트였다
- JAR 파일에서 합성 어노테이션 정의도 추출 가능

**3. 이벤트 기반 아키텍처의 트레이드오프**

| 얻은 것 | 희생한 것 |
|--------|----------|
| 느슨한 결합 | 흐름 추적 어려움 |
| 독립적인 확장 | 멱등성 구현 필수 |
| 장애 격리 | 비동기 이해 필요 |

**4. Spring Modulith의 역할 이해**

- Modulith는 "이벤트 전달 보장 + 재시도"만 제공
- Saga Orchestrator가 아님
- 보상 로직은 개발자가 직접 구현 (보상 이벤트 발행)

### 다른 개발자에게

이벤트 리스너를 사용할 때 다음 질문들을 던지세요:

- **"이 리스너의 예외가 원래 작업을 실패시켜야 하는가?"**
  - Yes → `@EventListener` (같은 TX)
  - No → `@ApplicationModuleListener` (비동기)

- **"클라이언트가 이 예외를 알아야 하는가?"**
  - Yes → `@EventListener`
  - No → `@ApplicationModuleListener`

- **"이 리스너가 재시도되어도 안전한가?"**
  - 멱등성 보장 확인 (eventId 기반 중복 체크)

그리고 한 가지 더: **Spring Framework 소스코드를 두려워하지 마세요.** GitHub에서 검색하면 주석까지 친절하게 설명되어 있습니다. 문서에 없는 동작은 소스코드가 진실입니다.

## 참고 자료

### Spring Framework
- Transaction Management: https://docs.spring.io/spring-framework/reference/data-access/transaction.html
- AbstractPlatformTransactionManager 소스: https://github.com/spring-projects/spring-framework/blob/main/spring-tx/src/main/java/org/springframework/transaction/support/AbstractPlatformTransactionManager.java
- Spring Framework Issue #28685 (AFTER_COMMIT 예외 전파): https://github.com/spring-projects/spring-framework/issues/28685

### Spring Modulith
- Spring Modulith Events: https://docs.spring.io/spring-modulith/reference/events.html
- @ApplicationModuleListener: https://docs.spring.io/spring-modulith/reference/events.html#application-module-listener
- Event Externalization: https://docs.spring.io/spring-modulith/reference/events-externalization.html

### 실무 아티클
- Baeldung - @TransactionalEventListener: https://www.baeldung.com/spring-events#transactional
- Spring Puzzler - TransactionalEventListener: https://softice.dev/posts/spring_puzzler_transactional_event_listener/
- Baeldung - Event Externalization with Spring Modulith: https://www.baeldung.com/spring-modulith-event-externalization

### 프로젝트
- Giftify 백엔드: https://github.com/team201/giftify-be (비공개)
- 이벤트 리스너 표준: `.claude/CLAUDE.md` (프로젝트 아키텍처 가이드)
