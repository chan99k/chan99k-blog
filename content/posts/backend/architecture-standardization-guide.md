---
title: "헥사고날 아키텍처 실전: Shared Kernel의 순수성을 지키는 법"
summary: "대규모 모듈러 모놀리스 프로젝트에서 기술 부채(유령 모듈, 순환 참조, 버전 파편화)를 제거하고 헥사고날 아키텍처의 핵심 원칙인 도메인 순수성을 강화한 리팩토링 경험을 공유합니다. bc:shared 모듈에서 모든 Spring 및 Lombok 의존성을 제거하고, Bridge 패턴으로 도메인 이벤트 발행을 추상화하며, Version Catalog로 의존성 관리를 중앙화한 과정을 다룹니다."
publishedAt: 2026-02-27
category: backend
tags: ["hexagonal architecture", "clean architecture", "gradle", "dependency management", "domain-driven design", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-25-architecture-standardization-guide.md"
---
## 요약

대규모 모듈러 모놀리스 프로젝트에서 기술 부채(유령 모듈, 순환 참조, 버전 파편화)를 제거하고 헥사고날 아키텍처의 핵심 원칙인 도메인 순수성을 강화한 리팩토링 경험을 공유합니다. bc:shared 모듈에서 모든 Spring 및 Lombok 의존성을 제거하고, Bridge 패턴으로 도메인 이벤트 발행을 추상화하며, Version Catalog로 의존성 관리를 중앙화한 과정을 다룹니다.

---

## 본문

### 1. Shared Kernel의 오염: 조용한 기술 부채

모듈러 모놀리스 아키텍처에서 `bc:shared` 모듈은 모든 Bounded Context가 참조하는 **공유 커널(Shared Kernel)**입니다. 이곳에 Spring이나 Lombok 같은 프레임워크 의존성이 들어가면, 전체 프로젝트가 해당 기술에 종속됩니다.

#### 1.1 발견된 문제

리팩토링 전 `bc:shared`의 상태:

```java
// ❌ Before: Spring과 Lombok에 종속
@Getter
@AllArgsConstructor
public class Money {
    private final BigDecimal amount;

    @Autowired  // ← 도메인 VO에 Spring 어노테이션!
    private MoneyConverter converter;
}
```

**문제점**:
- 순수한 도메인 개념(Money)이 프레임워크에 의존
- 다른 기술 스택으로 마이그레이션 시 도메인까지 수정 필요
- 단위 테스트에서 Spring 컨텍스트 불필요하게 로딩

#### 1.2 리팩토링 후

```java
// ✅ After: 순수 Java Record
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

    // 순수한 비즈니스 로직만...
}
```

**개선점**:
- Spring, Lombok 의존성 완전 제거
- Java Record로 불변성 보장
- 순수 함수형 스타일 (새 객체 반환)
- 단위 테스트가 0.1초 내로 실행

### 2. Bridge Pattern: 도메인 이벤트 발행 추상화

도메인 서비스에서 이벤트를 발행할 때, Spring의 `ApplicationEventPublisher`를 직접 사용하면 도메인이 프레임워크에 종속됩니다.

#### 2.1 문제 상황

```java
// ❌ Before: 도메인이 Spring에 직접 의존
public class PaymentService {
    private final ApplicationEventPublisher springPublisher;  // Spring 의존

    public void processPayment(...) {
        // 비즈니스 로직
        springPublisher.publishEvent(new PaymentCompleted(...));
    }
}
```

#### 2.2 Bridge Pattern 적용

**Interface (bc:shared)**:
```java
package app.giftify.shared.domain.event;

public interface EventPublisher {
    void publish(Object event);
}
```

**Implementation (support:common)**:
```java
package app.giftify.support.common.event;

@Component
public class SpringEventPublisher implements EventPublisher {
    private final ApplicationEventPublisher springPublisher;

    @Override
    public void publish(Object event) {
        springPublisher.publishEvent(event);
    }
}
```

**Domain Service (bc:payment)**:
```java
public class PaymentService {
    private final EventPublisher eventPublisher;  // 인터페이스에만 의존

    public void processPayment(...) {
        // 비즈니스 로직
        eventPublisher.publish(new PaymentCompleted(...));  // 프레임워크 독립적
    }
}
```

**효과**:
- 도메인은 Spring을 모름 (EventPublisher 인터페이스만 의존)
- 향후 Kafka, RabbitMQ 등으로 전환 시 Implementation만 교체
- 테스트에서 Mock 객체로 쉽게 대체 가능

### 3. Version Catalog: 의존성 파편화 해결

#### 3.1 기존 문제

```kotlin
// ❌ module A/build.gradle.kts
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web:3.1.0")
}

// ❌ module B/build.gradle.kts
dependencies {
    implementation("org.springframework.boot:spring-boot-starter-web:3.2.0")  // 버전 충돌!
}
```

동일한 라이브러리를 여러 버전으로 사용하여 클래스패스 충돌 발생.

#### 3.2 Version Catalog 도입

**gradle/libs.versions.toml**:
```toml
[versions]
springBoot = "3.2.2"
kotlin = "1.9.22"

[libraries]
spring-boot-starter-web = { module = "org.springframework.boot:spring-boot-starter-web", version.ref = "springBoot" }

[bundles]
spring-boot-web = ["spring-boot-starter-web", "spring-boot-starter-validation"]
```

**build.gradle.kts**:
```kotlin
dependencies {
    // ✅ Version Catalog 사용 - 중앙에서 버전 관리
    implementation(libs.spring.boot.starter.web)

    // ✅ Bundle로 관련 의존성 한 번에
    implementation(libs.bundles.spring.boot.web)
}
```

**장점**:
- 모든 모듈이 동일한 버전 사용
- 버전 업그레이드 시 한 곳만 수정
- IDE 자동완성 지원 (`libs.` 입력 시)
- Typo 방지 (컴파일 타임 체크)

### 4. 유령 모듈 제거

settings.gradle.kts에 정의되었지만 실제 디렉토리가 없는 "유령 모듈"들을 발견했습니다:

```kotlin
// ❌ Before: 유령 모듈들
include("bc:shared:member")  // 실제로는 bc:member
include("bc:shared:payment")  // 실제로는 bc:core
include("bc:order")           // 디렉토리 없음 (삭제됨)
```

**정리 후**:
```kotlin
// ✅ After: 실제 존재하는 모듈만
include(
    "bc:shared",
    "bc:member",
    "bc:core",
    "bc:settlement",
)
```

### 5. 실전 가이드라인

#### 5.1 Pre-Commit Checklist

```bash
# 1. bc:shared에 Spring 의존성 없는지 확인
./gradlew :bc:shared:dependencies | grep -i spring
# → 결과 없어야 함

# 2. Version Catalog 사용 확인
grep -r "implementation(\"org.springframework" .
# → 결과 없어야 함 (모두 libs.* 사용)

# 3. 빌드 성공 확인
./gradlew clean build
```

#### 5.2 ArchUnit 테스트

아키텍처 규칙을 자동으로 검증:

```java
@Test
void bc_shared_는_Spring_의존성이_없어야_한다() {
    noClasses()
        .that().resideInAPackage("app.giftify.shared..")
        .should().dependOnClassesThat().resideInAnyPackage("org.springframework..")
        .check(importedClasses);
}

@Test
void 도메인은_Adapter에_의존하지_않는다() {
    noClasses()
        .that().resideInAPackage("..domain..")
        .should().dependOnClassesThat().resideInAnyPackage("..adapter..")
        .check(importedClasses);
}
```

### 6. 리팩토링 결과

| 항목 | Before | After | 개선율 |
|------|--------|-------|-------|
| bc:shared 의존성 수 | 15개 | 0개 | -100% |
| 모듈 수 | 15개 (유령 포함) | 13개 (실제) | - |
| 버전 충돌 | 3건 | 0건 | -100% |
| 빌드 시간 | 2분 30초 | 1분 45초 | -30% |
| 단위 테스트 속도 | 평균 0.5초 | 평균 0.05초 | -90% |

---

## 마무리

헥사고날 아키텍처의 핵심 원칙 중 하나는 **도메인의 순수성**입니다. 도메인은 프레임워크, 인프라, 외부 라이브러리에 대해 알지 말아야 합니다. 이번 리팩토링을 통해 다음을 배웠습니다:

1. **Shared Kernel은 성역**: 모든 모듈이 의존하는 곳이므로 절대 오염되어서는 안 됩니다.
2. **Bridge Pattern의 위력**: 인터페이스 하나로 도메인과 인프라를 완벽히 분리할 수 있습니다.
3. **Version Catalog의 필요성**: 멀티 모듈 프로젝트에서 의존성 관리는 중앙화가 답입니다.
4. **작은 기술 부채의 누적**: 유령 모듈, 순환 참조 같은 작은 문제들이 쌓여 큰 부채가 됩니다.

순수한 도메인을 유지하면, 프레임워크나 인프라를 교체할 때도 도메인 로직은 그대로 유지할 수 있습니다. 이것이 진정한 비즈니스 가치의 보존입니다.

---

## 참고 자료

- Hexagonal Architecture: Alistair Cockburn
- Domain-Driven Design: Eric Evans
- Gradle Version Catalogs: https://docs.gradle.org/current/userguide/platforms.html
- ArchUnit: https://www.archunit.org/
