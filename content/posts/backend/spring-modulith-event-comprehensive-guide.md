---
title: "Spring Modulith 이벤트 완전 가이드: 리스너 어노테이션 비교부터 아웃박스 패턴까지"
summary: "Spring Modulith의 이벤트 시스템을 실제 프로젝트(Giftify)에 적용하면서 정리한 종합 가이드다. @EventListener, @TransactionalEventListener, @ApplicationModuleListener의 차이점, 아웃박스 패턴, 이벤트 외부화(@Externalized)까지 실전 경험을 바탕으로 설명한다."
publishedAt: 2026-02-27
category: backend
tags: ["spring-modulith", "event-driven", "application-module-listener", "transactional-event-listener", "outbox-pattern", "spring"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-21-spring-modulith-event-comprehensive-guide.md"
---
# Spring Modulith 이벤트 완전 가이드

## 요약

Spring Modulith의 이벤트 시스템을 실제 프로젝트(Giftify)에 적용하면서 정리한 종합 가이드다. `@EventListener`, `@TransactionalEventListener`, `@ApplicationModuleListener`의 차이점, 아웃박스 패턴, 이벤트 외부화(`@Externalized`)까지 실전 경험을 바탕으로 설명한다.

## 이벤트 리스너 어노테이션 비교

### 1. @EventListener

가장 기본적인 Spring 이벤트 리스너. 동기 실행, 발행자의 트랜잭션 내에서 동작한다.

```java
@EventListener
public void handle(OrderCreatedEvent event) {
    // 발행자 트랜잭션 안에서 실행
    // 예외 발생 시 발행자 트랜잭션도 롤백
}
```

**사용 시점**: 같은 트랜잭션 안에서 반드시 함께 처리되어야 하는 경우

### 2. @TransactionalEventListener

트랜잭션 커밋 후(AFTER_COMMIT) 실행. 그러나 **여전히 동기적**이다.

```java
@TransactionalEventListener(phase = AFTER_COMMIT)
public void handle(OrderCreatedEvent event) {
    // 발행자 트랜잭션 커밋 후 실행
    // BUT: 예외 발생 시 HTTP 500이 클라이언트에게 전달됨!
    // (DB는 이미 커밋됨 → 불일치 상태)
}
```

**함정**: DB는 커밋되었는데 클라이언트에게 500 에러가 반환되는 불일치 상태 발생 가능

### 3. @ApplicationModuleListener (권장)

Spring Modulith가 제공하는 리스너. 비동기 실행 + 아웃박스 패턴으로 at-least-once 보장.

```java
@ApplicationModuleListener
public void handle(OrderCreatedEvent event) {
    // 비동기, 별도 트랜잭션에서 실행
    // EVENT_PUBLICATION 테이블에 기록
    // 실패 시 자동 재시도 (60초 주기)
}
```

**핵심 차이**: 발행자 트랜잭션과 완전히 분리, 실패 시 재시도

## 아웃박스 패턴

Spring Modulith는 내장 아웃박스 패턴을 제공한다.

```
발행자 트랜잭션:
  1. 비즈니스 로직 실행
  2. EVENT_PUBLICATION 테이블에 이벤트 저장 (같은 TX)
  3. COMMIT

비동기 리스너:
  1. EVENT_PUBLICATION에서 미완료 이벤트 조회
  2. 리스너 실행
  3. 성공 시 COMPLETION_DATE 갱신
  4. 실패 시 60초 후 재시도
```

## Giftify에서의 실전 적용

Giftify 프로젝트에서 17개의 이벤트 리스너를 분류한 결과:

| 카테고리 | 사용 어노테이션 | 파일 수 |
|---------|---------------|--------|
| 모듈 간 비동기 통신 | @ApplicationModuleListener | 12 |
| 같은 모듈 내 후처리 | @TransactionalEventListener | 3 |
| 동기 처리 필수 | @EventListener | 2 |

### 주의사항

1. **발행 측에 @Transactional 필수**: 없으면 아웃박스 테이블에 저장되지 않아 리스너가 실행되지 않음
2. **리스너 멱등성 필수**: at-least-once이므로 중복 실행 가능
3. **REQUIRES_NEW 주의**: 리스너 내에서 호출하는 서비스가 `REQUIRED`면 트랜잭션 전파 함정에 빠짐

## @Externalized: 이벤트 외부화

MSA로 전환 시 Modulith 이벤트를 Kafka로 외부화할 수 있다.

```java
@Externalized("payment-events::#{#this.paymentId()}")
public record PaymentCompletedEvent(Long paymentId, Money amount) {}
```

현재는 JVM 내 이벤트로 동작하다가, 서비스 분리 시 Kafka 토픽으로 자동 전환된다.

## 참고자료

- [Spring Modulith Reference - Events](https://docs.spring.io/spring-modulith/reference/events.html)
- [Spring Framework - Events](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html#context-functionality-events)
- Giftify 이벤트 리스너: `bc/core/src/main/java/app/giftify/*/adapter/inbound/event/`
