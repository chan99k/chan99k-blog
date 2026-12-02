---
title: "헥사고날 아키텍처로 Money 도메인 구현하기: Wallet, Settlement, Snapshot Pattern"
summary: "PRD 요구사항에 따라 예치금, 출금, 정산 기능을 구현하면서 헥사고날 아키텍처와 DDD 패턴을 실전 적용한 경험을 공유합니다. Money VO, Wallet 도메인, Settlement 도메인을 순수 Java로 구현하고, Snapshot Pattern으로 영속화 계층을 분리하며, 51개의 단위 테스트로 비즈니스 로직을 검증한 과정을 다룹니다."
publishedAt: 2026-02-27
category: backend
tags: ["hexagonal architecture", "ddd", "domain model", "snapshot pattern", "money pattern", "payment"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-26-money-module-hexagonal-implementation.md"
---
## 요약

PRD 요구사항에 따라 예치금, 출금, 정산 기능을 구현하면서 헥사고날 아키텍처와 DDD 패턴을 실전 적용한 경험을 공유합니다. Money VO, Wallet 도메인, Settlement 도메인을 순수 Java로 구현하고, Snapshot Pattern으로 영속화 계층을 분리하며, 51개의 단위 테스트로 비즈니스 로직을 검증한 과정을 다룹니다.

---

## 본문

### 1. Money Pattern: 금액을 객체로

Martin Fowler의 Money Pattern을 활용하여 금액 연산을 타입 안전하게 처리합니다:

```java
public record Money(BigDecimal amount) implements Comparable<Money> {

    public static Money of(long amount) {
        return new Money(new BigDecimal(String.valueOf(amount)));
    }

    public Money plus(Money other) {
        validateNotNull(other);
        return new Money(this.amount.add(other.amount));
    }

    public Money minus(Money other) {
        validateNotNull(other);
        return new Money(this.amount.subtract(other.amount));
    }

    public boolean isLessThan(Money other) {
        return compareTo(other) < 0;
    }
}
```

**장점**:
- 타입 안전성: `wallet.charge(1000)` 대신 `wallet.charge(Money.of(1000))`
- 단위 명확: 원화인지 달러인지 타입으로 구분 가능
- 연산 캡슐화: plus(), minus()로 불변 객체 유지

### 2. Wallet 도메인: 상태 전이와 불변성

```java
public class Wallet extends BaseDomainModel {
    private static final Money MINIMUM_CHARGE_AMOUNT = Money.of(1000);

    private final Long memberId;
    private Money balance;

    public void charge(Money amount) {
        validateNull(amount, "amount");
        if (amount.isLessThan(MINIMUM_CHARGE_AMOUNT)) {
            throw new WalletException(WalletErrorCode.CHARGE_AMOUNT_BELOW_MINIMUM);
        }
        balance = balance.plus(amount);
    }

    public void withdraw(Money amount) {
        validateNull(amount, "amount");
        if (balance.isLessThan(amount)) {
            throw new WalletException(WalletErrorCode.INSUFFICIENT_BALANCE);
        }
        balance = balance.minus(amount);
    }
}
```

**비즈니스 규칙 캡슐화**:
- 최소 충전 금액 검증 (1,000원)
- 잔액 부족 검증
- 상태 변경은 항상 검증 후 실행

### 3. Snapshot Pattern: 도메인과 영속화 분리

```java
// 도메인 모델
public class Wallet {
    public WalletSnapshot snapshot() {
        return new WalletSnapshot(getId(), memberId, balance);
    }

    public static Wallet restore(WalletSnapshot snapshot) {
        return new Wallet(snapshot.id(), snapshot.memberId(), snapshot.balance());
    }
}

// 스냅샷 VO
public record WalletSnapshot(
    Long id,
    Long memberId,
    Money balance
) {}

// JPA Adapter
@Entity
public class JpaWallet {
    @Id private Long id;
    private Long memberId;
    private BigDecimal balance;

    public WalletSnapshot toSnapshot() {
        return new WalletSnapshot(id, memberId, Money.of(balance));
    }

    public static JpaWallet from(WalletSnapshot snapshot) {
        var entity = new JpaWallet();
        entity.id = snapshot.id();
        entity.memberId = snapshot.memberId();
        entity.balance = snapshot.balance().amount();
        return entity;
    }
}
```

**이 패턴의 장점**:
- 도메인 모델과 JPA Entity 독립적 진화
- 도메인 테스트에 JPA 불필요
- ORM 벤더 교체 시 도메인 영향 없음

### 4. 실전 적용 결과

**51개 단위 테스트 통과**:
```java
@Test
void charge_최소금액미만_예외발생() {
    // given
    Wallet wallet = Wallet.create(memberId, Money.zero());

    // when & then
    assertThatThrownBy(() -> wallet.charge(Money.of(500)))
        .isInstanceOf(WalletException.class)
        .hasMessage("최소 충전 금액은 1,000원입니다.");
}

@Test
void withdraw_잔액부족_예외발생() {
    // given
    Wallet wallet = Wallet.create(memberId, Money.of(5000));

    // when & then
    assertThatThrownBy(() -> wallet.withdraw(Money.of(10000)))
        .isInstanceOf(WalletException.class);
}
```

---

## 마무리

헥사고날 아키텍처의 핵심은 **도메인을 중심에 두고 외부 세계를 포트로 추상화**하는 것입니다. Money Pattern, Snapshot Pattern 같은 실전 패턴을 적용하면, 유지보수 가능하고 테스트하기 쉬운 코드를 작성할 수 있습니다.

---

## 참고 자료

- Martin Fowler - Money Pattern
- Vernon Vaughn - Implementing Domain-Driven Design
- Alistair Cockburn - Hexagonal Architecture
