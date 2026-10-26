---
title: "선물 펀딩 플랫폼 Giftify의 DDD 아키텍처 설계 여정: 이상과 현실 사이의 균형 찾기"
summary: "Giftify는 \"친구들이 함께 돈을 모아 친구에게 선물을 구매한다\"는 비즈니스를 구현하는 선물 펀딩 플랫폼입니다. DDD 아키텍처를 설계하는 과정에서 직면한 질문들(\"Wishlist는 Member에 포함되어야 하나?\", \"Wallet은 Payment의 일부인가?\")과 그 해답을 찾아가는 여정을 기록했습니다. 이상적인 바운디드 컨텍스트 분리보다 팀 규모와 리소스 제약에 맞는 실용적 타협을 선택했으며, 그 과정에서 \"같은 모듈이어도 애그리것 간 규칙은 지킨다\"는 원칙을 통해 향후 확장 가능성을 확보했습니다."
publishedAt: 2026-02-27
category: architecture
tags: ["ddd", "architecture", "bounded-context", "aggregate", "modular-monolith", "spring-modulith"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-08-ddd-architecture-design-giftify.md"
---
## 요약

Giftify는 "친구들이 함께 돈을 모아 친구에게 선물을 구매한다"는 비즈니스를 구현하는 선물 펀딩 플랫폼입니다. DDD 아키텍처를 설계하는 과정에서 직면한 질문들("Wishlist는 Member에 포함되어야 하나?", "Wallet은 Payment의 일부인가?")과 그 해답을 찾아가는 여정을 기록했습니다. 이상적인 바운디드 컨텍스트 분리보다 팀 규모와 리소스 제약에 맞는 실용적 타협을 선택했으며, 그 과정에서 "같은 모듈이어도 애그리것 간 규칙은 지킨다"는 원칙을 통해 향후 확장 가능성을 확보했습니다.

## 배경: "위시리스트는 어디에 있어야 하는가?"라는 질문에서 시작된 아키텍처 여정

Giftify 프로젝트를 시작하면서 가장 먼저 마주한 질문은 단순했습니다.

> "사용자가 받고 싶은 선물을 담아두는 위시리스트는 Member 모듈에 있어야 하나요, 아니면 Product 모듈에 있어야 하나요?"

이 질문에 답하려면 먼저 DDD의 핵심 개념들을 이해해야 했습니다. 도메인(Domain), 바운디드 컨텍스트(Bounded Context), 모듈(Module), 애그리것(Aggregate)이라는 용어들이 책과 블로그마다 조금씩 다르게 설명되어 있었고, 우리 프로젝트에 어떻게 적용해야 할지 명확하지 않았습니다.

### DDD 개념의 계층 구조 정리

혼란을 해소하기 위해 먼저 개념들의 계층 구조를 정리했습니다.

```
도메인 (Domain) - "우리가 뭘 만드는가?"
  └── 바운디드 컨텍스트 (Bounded Context) - "같은 단어가 다른 뜻인가?"
        └── 모듈 (Module) - 물리적 코드 구조, 실용적 판단
              └── 애그리것 (Aggregate) - "함께 저장되어야 하나?"
```

| 개념 | 정의 | 식별 기준 |
|------|------|----------|
| 도메인 | 해결하려는 비즈니스 문제 영역 전체 | "우리가 뭘 만드는가?" |
| 바운디드 컨텍스트 | 같은 언어(Ubiquitous Language)가 통하는 경계 | "같은 단어가 다른 뜻인가?" |
| 모듈 | 물리적 코드 패키지 | 팀, 배포, 변경 빈도 등 실용적 판단 |
| 애그리것 | 트랜잭션 일관성 경계 | "함께 저장되어야 하나?" |

이 정리를 바탕으로 Giftify 도메인의 핵심 흐름을 정의했습니다:

> "사용자가 친구가 등록해 놓은 위시아이템을 선택해서 펀딩을 열고, 친구들이 참여 결제하면, 목표 달성 시 정산된다."

## 발견 과정: 8개의 핵심 질문과 답변

설계 과정에서 팀 내부에서 논의된 8개의 핵심 질문이 있었습니다. 각 질문에 대한 답변이 최종 아키텍처를 형성했습니다.

### Q1: Wishlist는 Member에 포함되어야 하나, 별도 컨텍스트인가?

**질문의 본질:** 위시리스트를 "소셜 맥락"으로 볼 것인가, "쇼핑 맥락"으로 볼 것인가?

**판단 근거:**
- 위시리스트는 "누구의" 위시리스트인가가 가장 중요 → 소셜 맥락
- Member 정보(닉네임, 프로필) 변경이 Wishlist에 영향을 주지 않음 → 독립적
- 친구의 위시리스트를 조회해야 확인 가능 → 접근 권한이 소셜 관계에 의존

**결정:** `bc/member` 모듈에 wishlist 패키지로 포함

**향후 확장 고려사항:**
- catalog 모듈 분리 시 **ProductReplica 패턴** 적용
- WishlistItem이 Product를 직접 참조하지 않고, Product의 복제본(ID, 이름, 가격, 이미지)을 저장
- 이벤트 기반으로 Replica 동기화

### Q2: Payment, Wallet, Settlement은 어떻게 나눠야 하나?

**질문의 본질:** 돈의 흐름을 하나의 모듈로 통합할 것인가, 각각 분리할 것인가?

**판단 근거:**
- Payment: 외부 PG사 연동, 주문-결제 연결
- Wallet: 예치금 충전/출금/사용, 쿠폰 관리 (향후)
- Settlement: 판매자 정산, 플랫폼 수수료

**결정:** 같은 모듈(`bc/payment`), 다른 애그리것

```java
bc/payment/
├── payment/     // Payment 애그리것
├── wallet/      // Wallet 애그리것
└── settlement/  // Settlement 애그리것 (향후 분리 예정)
```

**이유:**
- Finance 도메인으로 통합하되, 각각 독립적인 애그리것으로 관리
- 필요시 Gradle 모듈 분리만으로 서비스 분리 가능 (패키지 구조 유지)
- 이벤트 기반 통신으로 결합도 최소화

### Q3: FundingParticipant는 Funding의 내부 엔티티인가, 별도 애그리것인가?

**질문의 본질:** 펀딩 참여자 정보를 어떤 단위로 관리할 것인가?

**판단 근거:**
- 펀딩 하나에 평균 10명 내외 참여 → 메모리 부담 적음
- 참여자 목록은 Funding을 통해서만 조회 → 독립 조회 불필요
- 개별 참여자 수정이 빈번 (축하 메시지, 금액 수정) → 별도 관리 필요?

**결정:** Funding 애그리것 내부에 포함

**트레이드오프:**
- 참여자 한 명만 수정해도 Funding 전체를 다시 저장 → 성능 trade-off 수용
- 10명 내외로 메모리 부담 적고, 접근 패턴이 "Funding → Participants" 방향이므로 통합이 자연스러움

### Q4: Order와 Payment의 관계는 어떻게 볼 것인가?

**질문의 본질:** 주문과 결제를 같은 트랜잭션에서 처리할 것인가?

**판단 근거:**
- 주문 취소 → 결제 취소 연쇄 반응
- 그러나 예치금 충전은 주문 없는 결제 → Order와 Payment는 1:1이 아님
- 외부 PG 연동 실패 시 재시도 필요 → 트랜잭션 분리

**결정:** Order와 Payment는 별개 애그리것, 이벤트로 연결

```java
// Order 쪽
order.create();
orderRepository.save(order);
eventPublisher.publish(new OrderCreatedEvent(...));

// Payment 쪽
@ApplicationModuleListener
void handle(OrderCreatedEvent event) {
    payment.execute();
    eventPublisher.publish(new PaymentSucceededEvent(...));
}
```

### Q5~Q8: Cart, Friendship, 예치금 충전, 참여 이력

나머지 질문들도 유사한 분석 과정을 거쳤습니다:

| 질문 | 결정 | 핵심 근거 |
|------|------|----------|
| Cart 위치 | funding (향후 catalog 분리) | 일반 구매 확장 대비 |
| Friendship | member | 사용자 간 관계, 단순 조회 권한 |
| 예치금 충전 | WalletTransaction | 주문이 아닌 지갑 트랜잭션 |
| 참여 이력 | 소프트 삭제 (status 변경) | 감사 추적, 히스토리 보존 |

## 해결 과정: 이상적인 분리보다 실용적 타협을 선택하다

### 최종 모듈 구조

```
bc/
├── shared/          # 공유 커널 (이벤트, VO)
├── member/          # 회원 + 위시리스트 + 친구관계
├── auth/            # 인증 (JWT, OAuth)
├── funding/         # 펀딩 + 상품 + 주문
├── payment/         # 결제 + 지갑 + 정산
└── notification/    # 알림
```

### 통합의 근거: "왜 이상적으로 분리하지 않았는가?"

DDD 책들은 바운디드 컨텍스트를 명확히 분리하라고 말합니다. 그러나 우리 팀은 의도적으로 통합을 선택했습니다.

**리소스 제약:**
- 팀 규모: 백엔드 개발자 3-4명
- 운영 부담: MSA는 인프라 복잡도 증가
- 개발 속도: 빠른 프로토타이핑 필요

**통합의 이점:**
- 코드 탐색 용이: 같은 저장소 내에서 전체 흐름 파악
- 배포 단순화: 단일 JAR 파일
- 트랜잭션 공유: 필요시 DB 트랜잭션 활용 가능
- 팀 소유권 명확: 모듈별 담당자 지정

### 통합했지만 규칙은 지킨다: 애그리것 간 원칙

**핵심 원칙:**

| 원칙 | 설명 | 위반 시 문제 |
|------|------|------------|
| ID 참조 | 애그리것 간 직접 객체 참조 금지 | 강한 결합, 순환 의존 |
| 트랜잭션 경계 | 하나의 트랜잭션 = 하나의 애그리것 | 불변식 위반 가능 |
| 이벤트 연결 | 애그리것 간 연결은 도메인 이벤트로 | 동기 호출의 커플링 |
| Repository 교차 | 조회는 허용, 쓰기는 각자 | 트랜잭션 경계 모호 |

**올바른 참조 방식:**

```java
// 잘못된 예: 직접 객체 참조
class SettlementItem {
    private Payment payment;  // Payment 애그리것 직접 참조
}

// 올바른 예: ID 참조
class SettlementItem {
    private Long paymentId;   // ID로만 참조
}
```

**이벤트 기반 연결:**

```java
// Payment 쪽: 이벤트 발행
payment.markAsReceived();
paymentRepository.save(payment);
eventPublisher.publishEvent(new PaymentReceivedEvent(
    payment.getId(), payment.getSellerId(), payment.getAmount()
));

// Settlement 쪽: 이벤트 구독 (다른 트랜잭션)
@ApplicationModuleListener
void handle(PaymentReceivedEvent event) {
    settlementService.createSettlement(
        event.getPaymentId(), event.getSellerId(), event.getAmount()
    );
}
```

### 이벤트 네이밍 표준

초기 구현에서 이벤트 이름이 타겟을 포함하여 지저분했습니다:

```java
// 문제: 타겟별로 이벤트 클래스 폭발
PaymentCompletedForFunding
PaymentCompletedForOrder
PaymentCompletedForCharge
```

**개선: 필드로 타겟 구분**

```java
public class PaymentCompletedEvent {
    private final Long paymentId;
    private final PaymentTarget target;  // FUNDING, ORDER, CHARGE
    private final Long targetId;
}

public enum PaymentTarget {
    FUNDING, ORDER, CHARGE
}
```

**마이그레이션 전략:**
- v2 디렉토리에 새 이벤트 작성
- 점진적으로 소비자 전환
- 기존 이벤트 삭제
- 롤백 용이 (v2 삭제로 원복)

## 결과: 확장 가능한 모듈러 모놀리스

### 달성한 것

1. **명확한 모듈 경계**: Spring Modulith로 의존성 검증
2. **이벤트 기반 통신**: 애그리것 간 느슨한 결합
3. **점진적 분리 가능**: 패키지 구조 유지하며 Gradle 모듈만 분리
4. **실용적 타협**: 리소스 제약 내에서 DDD 원칙 준수

### 향후 확장 로드맵

```
Phase 1 (현재): 모놀리스 (6개 모듈)
Phase 2: catalog 분리 (리소스 확보 시)
Phase 3: settlement 서버 분리 (@Externalized + Kafka)
Phase N: 필요시 추가 마이크로서비스 분리
```

## 마무리: 아키텍처는 "이상"보다 "현실"에 맞춰야 한다

### 핵심 교훈

- **컨텍스트 질문의 중요성:** "여기서 이 단어는 무슨 뜻인가?"를 끊임없이 질문하라
- **Actor 기준 분석:** "누가 이 API를 호출하는가?"로 모듈 경계를 결정하라
- **실용적 타협의 가치:** 이상적인 분리보다 팀 역량에 맞는 구조를 선택하라
- **규칙 준수의 중요성:** 모듈을 통합해도 애그리것 간 규칙은 코드로 지켜라
- **확장 가능성 확보:** 내부 패키지 분리로 향후 모듈 분리를 용이하게 하라

### 다른 개발자에게

DDD 책을 읽으면 "완벽한 바운디드 컨텍스트 분리"가 정답처럼 보입니다. 하지만 실제 프로젝트는 팀 규모, 일정, 리소스라는 현실적 제약 속에서 진행됩니다.

우리는 다음과 같은 질문으로 균형을 찾았습니다:

> "이 결정이 1년 후 팀을 괴롭힐까?"

Wishlist를 Member에 통합한 결정, Payment/Wallet/Settlement을 같은 모듈에 둔 결정 모두 이 질문에 "아니오"라고 답할 수 있었기에 내린 선택입니다. 필요하다면 언제든 분리할 수 있도록 경계는 명확히 그어두었습니다.

아키텍처는 처음부터 완벽할 필요가 없습니다. 진화할 수 있도록 설계하는 것이 더 중요합니다.

## 참고 자료

### DDD 및 아키텍처
- Evans, Eric. "Domain-Driven Design: Tackling Complexity in the Heart of Software." Addison-Wesley, 2003.
- Vernon, Vaughn. "Implementing Domain-Driven Design." Addison-Wesley, 2013.
- Martin Fowler. "Bounded Context." https://martinfowler.com/bliki/BoundedContext.html

### Spring Modulith
- Spring Modulith Reference: https://docs.spring.io/spring-modulith/reference/
- Spring Modulith - Application Modules: https://docs.spring.io/spring-modulith/reference/modules.html
- Spring Modulith - Event Publication: https://docs.spring.io/spring-modulith/reference/events.html

### 실무 적용 사례
- Giftify 백엔드 코드베이스: https://github.com/team201/giftify-be (비공개)
- 프로젝트 아키텍처 결정 문서: `docs/adr/0001-modular-monolith-architecture.md`
