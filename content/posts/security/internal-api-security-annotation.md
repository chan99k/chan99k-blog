---
title: "마이크로서비스 내부 API 보안: @InternalApiOnly 커스텀 어노테이션 설계와 구현"
summary: "모듈러 모놀리스 아키텍처에서 Bounded Context 간 내부 통신 API를 외부 공격으로부터 보호하기 위해 Spring Security 기반 커스텀 어노테이션을 설계하고 구현한 경험을 공유합니다. 단순한 permitAll() 설정의 보안 취약점을 발견하고, @PreAuthorize 메타 어노테이션을 활용한 재사용 가능한 보안 솔루션을 구축했습니다. 코드 레벨 명시적 보안 정책 적용부터 Defense in Depth 전략까지, 실전 아키텍처 설계 과정을 상세히 다룹니다."
publishedAt: 2026-02-27
category: security
tags: ["spring security", "microservices", "api security", "spring boot", "hexagonal architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-23-internal-api-security-annotation.md"
---
## 요약

모듈러 모놀리스 아키텍처에서 Bounded Context 간 내부 통신 API를 외부 공격으로부터 보호하기 위해 Spring Security 기반 커스텀 어노테이션을 설계하고 구현한 경험을 공유합니다. 단순한 `permitAll()` 설정의 보안 취약점을 발견하고, `@PreAuthorize` 메타 어노테이션을 활용한 재사용 가능한 보안 솔루션을 구축했습니다. 코드 레벨 명시적 보안 정책 적용부터 Defense in Depth 전략까지, 실전 아키텍처 설계 과정을 상세히 다룹니다.

---

## 본문

### 1. 문제 발견: Internal API의 보안 맹점

Giftify 프로젝트는 선물 펀딩 플랫폼으로, Payment, Order, Funding 등 여러 Bounded Context가 협력하는 모듈러 모놀리스 아키텍처를 채택하고 있습니다. Payment BC의 기능 확장 작업 중, 다른 BC에서 결제 정보를 동기적으로 조회할 수 있는 Internal API가 필요했습니다.

기존 보안 설정을 검토하던 중 심각한 취약점을 발견했습니다:

```java
// SharedSecurityConfig.java
.requestMatchers("/api/internal/**").permitAll() // 내부 api는 필터 적용x
```

이 설정으로 인해 `/api/internal/*` 경로의 모든 엔드포인트가 **인증 없이 누구나 접근 가능**한 상태였습니다. 이는 다음과 같은 보안 위험을 초래합니다:

- 외부 공격자가 결제 정보를 무단 조회 가능
- 멱등성 키 노출로 인한 결제 추적 가능
- 주문-결제 관계 정보 유출 위험

더 큰 문제는 UseCase 레벨에서도 권한 검증이 없었다는 점입니다:

```java
// QueryPaymentUseCase.java
// 일반 사용자용 - 권한 검증 있음
PaymentDetailResult getPayment(PaymentDetailQuery query);

// Internal API용 - 권한 검증 없음 (문제!)
Optional<Payment> findById(Long paymentId);
List<Payment> findByOrderId(String orderId);
```

Internal API 메서드들은 별도의 권한 검증 없이 데이터를 반환하므로, **Controller 레벨에서 보안을 확보**해야 했습니다.

### 2. 해결책 탐색: 세 가지 접근법

내부 API 보안을 위한 세 가지 접근법을 검토했습니다.

#### 방법 1: 커스텀 어노테이션 + @PreAuthorize

Spring Security의 Method Security를 활용하여 역할 기반 접근 제어를 구현하는 방식입니다.

```java
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
@PreAuthorize("hasRole('INTERNAL_SERVICE')")
public @interface InternalApiOnly { }
```

**장점**:
- 코드 레벨에서 보안 정책 명시적 표현
- 재사용 가능한 어노테이션으로 일관성 확보
- IDE에서 보안 적용 여부 즉시 확인 가능

**단점**:
- 토큰 탈취 시 외부에서도 접근 가능
- `ROLE_INTERNAL_SERVICE` 부여 방식 별도 구현 필요

#### 방법 2: 서비스 토큰 인증

각 BC에 전용 서비스 계정을 발급하고, API 키 또는 mTLS로 인증하는 방식입니다.

**장점**:
- 서비스 간 신뢰 관계 명확히 정의
- 호출 추적 및 감사 용이

**단점**:
- 토큰/키 관리 오버헤드
- 개발 환경 복잡도 증가

#### 방법 3: 네트워크 레벨 IP 제한

VPC, Security Group, 또는 API Gateway에서 `/api/internal/*` 경로를 내부 네트워크로만 제한하는 방식입니다.

**장점**:
- 가장 강력한 물리적 격리
- 애플리케이션 코드 변경 불필요

**단점**:
- 인프라 의존성
- 로컬 개발 시 테스트 복잡

### 3. Defense in Depth: 다층 방어 전략

세 가지 방법은 상호 배타적이지 않습니다. 보안에서 가장 중요한 원칙 중 하나인 **Defense in Depth(다층 방어)**를 적용하기로 결정했습니다.

```
외부 (인터넷)
    │
    ▼
[1차 방어] 방화벽/Security Group ❌ 외부 IP 차단
    │
    ▼
[2차 방어] @InternalApiOnly ❌ 역할 검증 실패
    │
    ▼
내부 서비스만 통과 ✅
```

**다층 보안의 핵심 원리:**

1. **네트워크 레벨 (1차)**: 외부 IP 자체를 차단하여 내부 네트워크에서만 접근 가능
2. **애플리케이션 레벨 (2차)**: 토큰 탈취 또는 내부 침투 시에도 역할 검증으로 추가 방어
3. **왜 둘 다 필요한가**: 네트워크만 있으면 내부 공격에 취약, 애플리케이션만 있으면 토큰 탈취에 취약

우리는 **방법 1을 우선 구현**하고, **방법 3을 인프라 팀과 협업하여 단계적으로 추가**하기로 했습니다.

### 4. 구현: @InternalApiOnly 어노테이션

#### 4.1 어노테이션 정의

Spring Security의 `@PreAuthorize`를 메타 어노테이션으로 활용했습니다:

```java
package app.giftify.security.common.annotation;

import org.springframework.security.access.prepost.PreAuthorize;

/**
 * 내부 서비스 간 통신용 API임을 표시하는 어노테이션.
 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
@Documented
@PreAuthorize("hasRole('INTERNAL_SERVICE')")
public @interface InternalApiOnly {
}
```

**핵심 설계 포인트**:

1. **메타 어노테이션 패턴**: `@PreAuthorize`를 직접 사용하지 않고 커스텀 어노테이션으로 래핑하여 보안 정책을 한 곳에서 관리
2. **클래스/메서드 레벨 모두 지원**: `@Target` 설정으로 유연한 적용 가능
3. **명시적 역할 검증**: `hasRole('INTERNAL_SERVICE')`로 명확한 접근 제어

#### 4.2 Controller 적용

Internal Payment Controller에 클래스 레벨로 어노테이션을 적용했습니다:

```java
@RestController
@RequestMapping("/api/internal/payments")
@InternalApiOnly  // 모든 메서드에 자동 적용
public class InternalPaymentController {

    private final InternalPaymentQueryUseCase queryUseCase;
    private final BulkPaymentAmountUseCase bulkUseCase;

    @GetMapping("/{paymentId}")
    public ResponseEntity<PaymentInfoResponse> getById(@PathVariable Long paymentId) {
        return queryUseCase.findById(paymentId)
            .map(PaymentInfoResponse::from)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/by-order-number/{orderNumber}")
    public ResponseEntity<PaymentInfoResponse> getByOrderNumber(
        @PathVariable String orderNumber) {
        return queryUseCase.findByOrderNumber(orderNumber)
            .map(PaymentInfoResponse::from)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/bulk-amounts")
    public Map<Long, Money> getBulkAmounts(
        @RequestBody List<Long> orderIds) {
        return bulkUseCase.getBulkAmounts(orderIds);
    }
}
```

**클래스 레벨 적용의 장점**:
- 모든 메서드에 일관된 보안 정책 적용
- 신규 엔드포인트 추가 시 보안 설정 누락 방지
- 코드 중복 제거

#### 4.3 민감 정보 필터링

응답 DTO에서 외부에 노출되어서는 안 되는 민감 정보를 제외했습니다:

```java
public record PaymentInfoResponse(
    Long paymentId,
    Long memberId,
    String orderNumber,
    Money amount,
    PaymentStatus status,
    PaymentType paymentType
    // paymentKey, approveCode 등 민감 정보 제외
) {
    public static PaymentInfoResponse from(Payment payment) {
        return new PaymentInfoResponse(
            payment.getId(),
            payment.getMemberId(),
            payment.getOrderNumber(),
            payment.getAmount(),
            payment.getStatus(),
            payment.getPaymentType()
        );
    }
}
```

이는 **계약에 의한 설계(Design by Contract)** 원칙을 따른 것으로, Internal API를 호출하는 다른 BC가 접근할 수 있는 필드를 명확히 정의합니다.

### 5. 아키텍처 원칙 준수

이번 구현은 Giftify 프로젝트의 헥사고날 아키텍처 원칙을 충실히 따랐습니다:

#### 5.1 낮은 결합도 (Loose Coupling)

BC 간 직접 참조 없이 Internal API를 통한 **계약 기반 통신**:

```
Order BC                Payment BC
   │                        │
   └─→ GET /internal/payments/{id}
              │
              └─→ PaymentInfoResponse (계약)
```

Order BC는 Payment BC의 내부 구현을 알 필요가 없으며, `PaymentInfoResponse` DTO만 이해하면 됩니다.

#### 5.2 명시적 보안 정책

코드 레벨에서 보안 요구사항이 명확히 드러납니다:

```java
@InternalApiOnly  // "이 API는 내부 서비스만 호출 가능"
public class InternalPaymentController { }
```

IDE에서 클래스를 열면 즉시 보안 정책을 확인할 수 있으며, 리뷰어도 보안 누락을 쉽게 발견할 수 있습니다.

#### 5.3 장애 격리 (Fault Isolation)

보안 검증이 실패해도 다른 모듈에 영향을 주지 않습니다. Spring Security는 403 Forbidden을 반환하고, 호출한 BC에서 적절히 처리합니다.

### 6. 실전 팁: Spring Security Method Security 활용

#### 6.1 @EnableMethodSecurity 설정 확인

커스텀 어노테이션이 작동하려면 Method Security가 활성화되어 있어야 합니다:

```java
@Configuration
@EnableMethodSecurity(prePostEnabled = true)
public class SecurityConfig { }
```

Giftify 프로젝트는 이미 이 설정이 되어 있었기 때문에 즉시 적용할 수 있었습니다.

#### 6.2 역할 부여 전략

현재는 `ROLE_INTERNAL_SERVICE` 역할을 부여하는 구현이 완료되지 않았습니다. 향후 다음과 같은 방법을 검토 중입니다:

1. **Auth0 Machine-to-Machine 토큰**
   - 각 BC에 M2M 애플리케이션 생성
   - JWT에 `roles` claim으로 `INTERNAL_SERVICE` 포함

2. **서비스 계정용 JWT 발급 시스템**
   - 내부 인증 서버에서 서비스별 JWT 발급
   - 짧은 만료 시간 (5분) + 자동 갱신

3. **API Key 기반 인증 (코드 주석의 FIXME)**
   ```java
   // FIXME :: API Key 를 통해 인증하는 방식으로 변경 필요
   ```
   - `X-API-Key` 헤더로 인증
   - 키 로테이션 정책 수립

#### 6.3 테스트 전략

통합 테스트에서 보안 동작을 검증해야 합니다:

```java
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
class InternalPaymentControllerSecurityTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Test
    void Internal_API_호출_시_ROLE_INTERNAL_SERVICE_없으면_403_반환() {
        // given: 일반 사용자 토큰
        String userToken = "Bearer " + generateUserToken();

        // when
        ResponseEntity<String> response = restTemplate.exchange(
            "/api/internal/payments/1",
            HttpMethod.GET,
            new HttpEntity<>(createHeaders(userToken)),
            String.class
        );

        // then
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void Internal_API_호출_시_ROLE_INTERNAL_SERVICE_있으면_200_반환() {
        // given: 내부 서비스 토큰
        String serviceToken = "Bearer " + generateServiceToken();

        // when
        ResponseEntity<PaymentInfoResponse> response = restTemplate.exchange(
            "/api/internal/payments/1",
            HttpMethod.GET,
            new HttpEntity<>(createHeaders(serviceToken)),
            PaymentInfoResponse.class
        );

        // then
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
    }
}
```

### 7. 확장 가능성: 다른 BC에 적용

`@InternalApiOnly` 어노테이션은 재사용 가능하도록 설계되었기 때문에, 다른 BC의 Internal API에도 동일하게 적용할 수 있습니다:

```java
// Member BC
@RestController
@RequestMapping("/api/internal/members")
@InternalApiOnly
public class InternalMemberController { }

// Order BC
@RestController
@RequestMapping("/api/internal/orders")
@InternalApiOnly
public class InternalOrderController { }

// Funding BC
@RestController
@RequestMapping("/api/internal/fundings")
@InternalApiOnly
public class InternalFundingController { }
```

모든 Internal API가 동일한 보안 정책을 따르므로, 전체 시스템의 일관성이 확보됩니다.

### 8. 트레이드오프와 향후 계획

#### 8.1 수용한 트레이드오프

현재 구현은 **토큰 탈취 시 일시적 취약점**이 존재합니다. 서비스 토큰을 획득한 공격자는 Internal API를 호출할 수 있습니다.

**완화 방안**:
- 서비스 토큰의 짧은 만료 시간 (5분)
- 토큰 로테이션 정책
- 호출 로그 모니터링 및 이상 탐지

#### 8.2 향후 개선 계획

1. **네트워크 레벨 보안 추가** (3개월 내)
   - VPC 내부 네트워크 제한
   - Security Group 규칙 추가
   - API Gateway에서 `/api/internal/**` 라우팅 제한

2. **서비스 토큰 발급 시스템** (6개월 내)
   - 내부 인증 서버 구축
   - 서비스별 credential 관리
   - 자동 갱신 메커니즘

3. **호출 추적 및 감사 로그** (진행 중)
   - 각 Internal API 호출 기록
   - 비정상 패턴 감지
   - 대시보드 구축

---

## 마무리

내부 API 보안은 종종 간과되기 쉬운 영역입니다. "내부 네트워크에서만 호출되니까 괜찮겠지"라는 가정은 위험합니다. 이번 경험을 통해 다음과 같은 교훈을 얻었습니다:

1. **코드 레벨 보안 정책의 중요성**: 네트워크 보안만으로는 부족하며, 애플리케이션 레벨에서도 명시적으로 보안을 적용해야 합니다.

2. **재사용 가능한 추상화**: 커스텀 어노테이션으로 보안 정책을 캡슐화하면 일관성을 유지하고 누락을 방지할 수 있습니다.

3. **Defense in Depth**: 단일 방어선에 의존하지 말고 다층 보안 전략을 수립해야 합니다.

4. **단계적 적용**: 완벽한 보안 시스템을 한 번에 구축하려 하지 말고, 점진적으로 개선해 나가는 것이 현실적입니다.

Spring Security의 Method Security는 강력하면서도 유연한 기능입니다. `@PreAuthorize`를 직접 사용하는 대신 도메인 특화 어노테이션으로 래핑하면, 보안 정책을 비즈니스 언어로 표현할 수 있습니다. 이는 코드의 가독성과 유지보수성을 크게 향상시킵니다.

---

## 참고 자료

### 코드 저장소
- [Spring Security Reference - Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html)
- [Spring Security - Meta Annotations](https://docs.spring.io/spring-security/reference/servlet/authorization/expression-based.html#meta-annotations)

### 관련 문서
- OWASP API Security Top 10: https://owasp.org/www-project-api-security/
- Defense in Depth: https://en.wikipedia.org/wiki/Defense_in_depth_(computing)
- Zero Trust Architecture: https://www.nist.gov/publications/zero-trust-architecture

### 프로젝트 컨텍스트
- Giftify Backend Architecture Guide (internal)
- Payment BC Phase 5 Implementation Plan (internal)
