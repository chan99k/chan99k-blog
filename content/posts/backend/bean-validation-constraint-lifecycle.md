---
title: "ConstraintValidator는 언제 생성되고 언제 소멸되는가: Jakarta Bean Validation 생명주기 심층 분석"
summary: "Spring Boot에서 @Valid와 @Validated를 사용하면서 ConstraintValidator의 생명주기에 대한 의문이 생겼다. 특히 커스텀 Validator에서 Spring Bean을 주입받을 수 있는지, 멀티스레드 환경에서 안전한지를 Jakarta Bean Validation 3.0 스펙 수준에서 분석했다."
publishedAt: 2026-02-27
category: backend
tags: ["bean-validation", "jakarta-validation", "constraint-validator", "spring-boot", "lifecycle", "spring"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-20-bean-validation-constraint-lifecycle.md"
---
# ConstraintValidator는 언제 생성되고 언제 소멸되는가

## 요약

Spring Boot에서 `@Valid`와 `@Validated`를 사용하면서 ConstraintValidator의 생명주기에 대한 의문이 생겼다. 특히 커스텀 Validator에서 Spring Bean을 주입받을 수 있는지, 멀티스레드 환경에서 안전한지를 Jakarta Bean Validation 3.0 스펙 수준에서 분석했다.

## 문제의 시작

Giftify 프로젝트에서 도메인 정책을 검증하는 커스텀 ConstraintValidator를 만들려고 했다. 단순한 형식 검증이 아닌, DB 조회가 필요한 비즈니스 규칙 검증이었다.

```java
public class UniqueEmailValidator implements ConstraintValidator<UniqueEmail, String> {

    private final MemberRepositoryPort memberRepository;  // Spring Bean 주입 필요

    // 이게 가능한가? Validator는 언제 생성되는가?
}
```

## 분석 결과

### Jakarta Validation 스펙의 Validator 생명주기

1. **생성 시점**: `ValidatorFactory.getValidator()` 호출 시 내부적으로 `ConstraintValidatorFactory`가 인스턴스 생성
2. **생명주기 관리**: 스펙 자체는 생명주기를 정의하지 않음 → 구현체(Hibernate Validator)에 위임
3. **Spring 통합**: `SpringConstraintValidatorFactory`가 Spring Bean으로 등록하여 DI 가능

### Hibernate Validator의 캐싱 전략

Hibernate Validator는 ConstraintValidator 인스턴스를 **캐싱**한다. 같은 제약 조건에 대해 매번 새로운 인스턴스를 생성하지 않고 재사용한다.

```
첫 번째 검증: UniqueEmailValidator 인스턴스 생성 → 캐시 저장
두 번째 검증: 캐시에서 기존 인스턴스 재사용
```

### 스레드 안전성

캐싱으로 인해 **ConstraintValidator는 반드시 스레드 안전(Thread-Safe)**해야 한다. 인스턴스 변수에 상태를 저장하면 안 된다.

```java
// WRONG: 스레드 안전하지 않음
public class BadValidator implements ConstraintValidator<Check, String> {
    private String currentValue;  // 상태 저장 → 위험!

    @Override
    public boolean isValid(String value, ConstraintValidatorContext ctx) {
        this.currentValue = value;  // 다른 스레드가 덮어쓸 수 있음
        return validate();
    }
}
```

### @Valid vs @Validated

| 특성 | @Valid (Jakarta) | @Validated (Spring) |
|------|-----------------|-------------------|
| 출처 | Jakarta EE | Spring Framework |
| 그룹 지원 | 불가 | 가능 |
| 적용 위치 | Controller 파라미터, 필드 | 클래스, 메서드 |
| AOP | 불필요 | MethodValidationPostProcessor 필요 |

## 교훈

1. **ConstraintValidator에 Spring Bean 주입은 가능**하지만, `SpringConstraintValidatorFactory` 설정이 전제
2. **Validator 인스턴스는 캐싱**되므로 반드시 스레드 안전하게 구현
3. **도메인 검증과 입력 검증을 분리**: 간단한 형식 검증은 Bean Validation, 복잡한 비즈니스 규칙은 도메인 서비스에서 처리

## 참고자료

- [Jakarta Bean Validation 3.0 Specification](https://jakarta.ee/specifications/bean-validation/3.0/)
- [Hibernate Validator Reference Guide](https://docs.jboss.org/hibernate/stable/validator/reference/en-US/html_single/)
- [Spring Framework Validation](https://docs.spring.io/spring-framework/reference/core/validation.html)
