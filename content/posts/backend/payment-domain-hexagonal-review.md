---
title: "76개 파일의 Payment 도메인을 Hexagonal Architecture로 검토하다"
summary: "Giftify의 Payment BC(76개 파일 + 공유 이벤트 15개)를 Hexagonal Architecture 관점에서 전면 검토했다. 도메인 순수성은 잘 유지되었으나, Adapter 계층에서의 타입 누출(JPA Entity의 도메인 침투)과 이벤트 아키텍처의 레거시/신규 혼재 문제를 발견했다."
publishedAt: 2026-02-27
category: backend
tags: ["hexagonal-architecture", "payment", "code-review", "ports-adapters", "architecture-audit"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-16-payment-domain-hexagonal-review.md"
---
## 요약

Giftify의 Payment BC(76개 파일 + 공유 이벤트 15개)를 Hexagonal Architecture 관점에서 전면 검토했다. 도메인 순수성은 잘 유지되었으나, Adapter 계층에서의 타입 누출(JPA Entity의 도메인 침투)과 이벤트 아키텍처의 레거시/신규 혼재 문제를 발견했다.

## 검토 범위

```
bc/core/.../payment/
  domain/             11파일  도메인 모델, 이벤트, 예외, 상태머신
  application/        32파일  UseCase, Command/Result, Service, Handler
  adapter/inbound/    13파일  Controller, EventListener, Scheduler
  adapter/outbound/   18파일  JPA, Toss PG, Encryption
  adapter/support/     1파일  암호화 지원
```

## 검토 결과

### PASS: 도메인 순수성

Payment 도메인 모델은 Spring, JPA 어노테이션 없이 순수 Java로 작성되어 있었다. `Payment`, `PaymentHistory`, `PaymentEventType` 등 핵심 클래스가 프레임워크 독립적이다.

### FAIL: Adapter 타입 누출

JPA Entity(`JpaPayment`)의 필드 타입이 도메인 계층에 노출되는 문제를 발견했다. Adapter 계층의 구현 세부사항이 도메인으로 역류하는 Hexagonal Architecture 위반이다.

```
문제 흐름:
JpaPayment (adapter) → Payment (domain) 변환 시
  JPA 특수 타입(예: PersistentBag)이 도메인까지 전파

해결:
  변환 시 새로운 불변 컬렉션으로 복사
  JpaPayment.toDomain() 메서드에서 방어적 복사 적용
```

### 이벤트 아키텍처 혼재

두 세대의 이벤트가 공존하고 있었다:
- **레거시**: `BaseDomainEvent` 상속 이벤트 4종
- **신규**: `PaymentExternalEvent` sealed interface + 5 구현체

이벤트 마이그레이션 전략을 수립하고, 점진적으로 sealed interface 기반으로 통일하는 방향을 제시했다.

## 개선 백로그

| # | 항목 | 우선순위 |
|---|------|---------|
| 1 | JPA Entity → Domain 변환 시 방어적 복사 | 높음 |
| 2 | 레거시 이벤트 → sealed interface 마이그레이션 | 중간 |
| 3 | Adapter Support 패키지 위치 재정의 | 낮음 |
| 4 | 테스트 커버리지 보강 (Service 계층) | 중간 |

## 교훈

1. **주기적 아키텍처 리뷰의 가치**: 76개 파일이 쌓이면서 초기 설계 원칙에서 벗어난 부분이 생긴다. 정기적인 아키텍처 검토가 기술 부채를 조기에 발견한다.
2. **Hexagonal의 핵심은 "방향"**: 의존성은 항상 바깥에서 안으로(Adapter → Domain). 이 방향이 역전되는 순간 아키텍처의 이점이 사라진다.
3. **이벤트 표준화의 중요성**: sealed interface는 이벤트 타입 안전성을 보장하고, 컴파일 타임에 누락된 핸들러를 잡을 수 있다.

## 참고자료

- [Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture/) - Alistair Cockburn
- [Spring Modulith Reference](https://docs.spring.io/spring-modulith/reference/)
- Giftify 코드베이스: `bc/core/src/main/java/app/giftify/payment/`
