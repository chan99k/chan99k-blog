---
title: "모듈러 모놀리스 실전 구현 전략: 도메인 간 통신과 의존성 제어"
summary: "모듈러 모놀리스 아키텍처의 청사진은 명확하지만, 실제 구현에는 수많은 의사결정이 필요합니다. 이 글에서는 Giftify 프로젝트에서 적용한 도메인 간 통신 메커니즘, Port 인터페이스 패턴, Spring Modulith를 활용한 이벤트 기반 통신, 그리고 ArchUnit을 활용한 아키텍처 규칙 강제 방법을 상세히 다룹니다."
publishedAt: 2026-02-27
category: architecture
tags: ["architecture", "modular-monolith", "spring-modulith", "hexagonal-architecture", "ddd"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-02-modular-monolith-design-principles.md"
---
## 요약

모듈러 모놀리스 아키텍처의 청사진은 명확하지만, 실제 구현에는 수많은 의사결정이 필요합니다. 이 글에서는 Giftify 프로젝트에서 적용한 도메인 간 통신 메커니즘, Port 인터페이스 패턴, Spring Modulith를 활용한 이벤트 기반 통신, 그리고 ArchUnit을 활용한 아키텍처 규칙 강제 방법을 상세히 다룹니다.

## 본문

### 모듈러 모놀리스의 핵심 과제

모듈러 모놀리스를 도입하기로 결정했다면, 다음 질문들에 답해야 합니다:

1. **도메인 간 통신은 어떻게?** - Order 도메인에서 Member 정보가 필요할 때 어떻게 가져오나?
2. **공유 코드는 어디에?** - Money, Address 같은 공통 값 객체를 어디에 두나?
3. **트랜잭션 경계는?** - 여러 도메인에 걸친 작업의 트랜잭션을 어떻게 관리하나?
4. **규칙 강제는?** - "BC 간 직접 참조 금지" 규칙을 어떻게 강제하나?

Giftify 프로젝트에서 이 질문들에 대한 실용적인 해답을 찾은 과정을 공유합니다.

### 원칙: "조회는 동기, 명령은 비동기"

도메인 간 통신의 가장 기본적인 원칙은 **목적에 따른 방식 선택**입니다.

| 통신 유형 | 사용 시점 | 모놀리스 구현 | MSA 전환 시 |
|---------|---------|------------|------------|
| **동기** | 조회(Query) - 즉시 응답 필요 | Port Interface | Feign/gRPC |
| **비동기** | 명령(Command) - 상태 변경 전파 | Spring Event | Kafka/RabbitMQ |

예를 들어:
- Order 생성 시 Member 정보 **조회** → 동기 (즉시 필요)
- Member 가입 시 Welcome 이메일 **발송** → 비동기 (나중에 처리해도 됨)

이 원칙을 따르면 MSA 전환 시에도 통신 방식을 그대로 유지할 수 있습니다.

### 동기 통신: Port 인터페이스 패턴

#### 구현 구조

Order 도메인에서 Member 정보가 필요한 경우를 예로 들겠습니다.

```
bc/order/
└── application/port/out/
    └── MemberPort.java          # 인터페이스

bc/order/
└── adapter/out/api/
    └── MemberApiAdapter.java    # 구현체
```

**Port 인터페이스 정의:**

```java
// bc/order/application/port/out/MemberPort.java
package app.giftify.order.application.port.out;

public interface MemberPort {
    MemberInfo findById(Long memberId);
    boolean existsById(Long memberId);
    List<MemberInfo> findByIds(List<Long> memberIds);
}

// 반환 타입은 Order 도메인의 DTO
public record MemberInfo(
    Long id,
    String nickname,
    String email
) {}
```

**Adapter 구현 (모놀리스):**

```java
// bc/order/adapter/out/api/MemberApiAdapter.java
package app.giftify.order.adapter.out.api;

@Component
public class MemberApiAdapter implements MemberPort {
    private final GetMemberUseCase getMemberUseCase;  // bc/member의 UseCase

    @Override
    public MemberInfo findById(Long memberId) {
        Member member = getMemberUseCase.getMemberById(memberId)
            .orElseThrow(() -> new MemberNotFoundException(memberId));

        // Member → MemberInfo 변환
        return new MemberInfo(
            member.getId(),
            member.getNickname(),
            member.getEmail()
        );
    }
}
```

이 구조의 핵심은:
1. Order 도메인은 `MemberPort` 인터페이스만 의존
2. Member 도메인의 구체적인 구현(Entity, Repository)을 모름
3. MSA 전환 시 `MemberApiAdapter`만 교체하면 됨

**Adapter 구현 (MSA 전환 후):**

```java
// bc/order/adapter/out/api/MemberFeignClient.java
@FeignClient(name = "member-service", url = "${member.service.url}")
public interface MemberFeignClient {
    @GetMapping("/api/internal/members/{memberId}")
    MemberResponse findById(@PathVariable Long memberId);
}

// Adapter는 Feign Client 호출로 변경
@Component
public class MemberApiAdapter implements MemberPort {
    private final MemberFeignClient feignClient;

    @Override
    public MemberInfo findById(Long memberId) {
        MemberResponse response = feignClient.findById(memberId);
        return new MemberInfo(
            response.id(),
            response.nickname(),
            response.email()
        );
    }
}
```

비즈니스 로직(`OrderService`)은 전혀 수정하지 않아도 됩니다. Adapter만 교체했을 뿐입니다.

#### Anti-Pattern: 직접 참조

**잘못된 방법:**

```java
// Order Service에서 Member Entity를 직접 import (금지!)
import app.giftify.member.adapter.out.jpa.MemberJpaEntity;

@Service
public class OrderService {
    private final MemberJpaRepository memberRepo;  // 금지!

    public void createOrder(CreateOrderCommand command) {
        MemberJpaEntity member = memberRepo.findById(command.memberId());  // 금지!
    }
}
```

이렇게 하면:
- Order가 Member의 내부 구현(JPA Entity)에 의존
- MSA 전환 시 Order 서비스 코드도 수정 필요
- BC 간 경계가 흐려짐

### 비동기 통신: Spring Event & Spring Modulith

#### 이벤트 발행 패턴

Member 가입 시 다양한 후속 작업이 필요한 경우를 예로 들겠습니다:
- Welcome 이메일 발송
- 초기 포인트 지급
- 추천인 포인트 적립

이들은 회원가입 트랜잭션과 별개로 처리되어야 하며, 실패해도 가입은 완료되어야 합니다.

**이벤트 정의:**

```java
// bc/shared/src/main/java/app/giftify/shared/event/UserAuthenticatedEvent.java
package app.giftify.shared.event;

public record UserAuthenticatedEvent(
    String authSub,
    String email,
    String provider,
    Instant occurredAt
) {}
```

이벤트는 `bc/shared`에 위치합니다. 왜냐하면 발행자(Member)와 구독자(Notification, Payment)가 모두 알아야 하는 "계약"이기 때문입니다.

**이벤트 발행:**

```java
// bc/member/.../application/service/LoginService.java
@Service
@Transactional
public class LoginService {
    private final ApplicationEventPublisher eventPublisher;
    private final GetMemberUseCase getMemberUseCase;
    private final RegisterMemberUseCase registerMemberUseCase;

    public MemberResponse login(LoginCommand command) {
        String authSub = auth0Service.validateIdToken(command.idToken());

        Optional<Member> existing = getMemberUseCase.getMemberByAuthSub(authSub);

        if (existing.isEmpty()) {
            // 신규 사용자 - 이벤트 발행
            eventPublisher.publishEvent(new UserAuthenticatedEvent(
                authSub,
                email,
                "auth0",
                Instant.now()
            ));
        }

        return existing.map(MemberResponse::from)
            .orElseGet(() -> MemberResponse.pending(email));
    }
}
```

**이벤트 구독 (Spring Modulith):**

```java
// bc/member/.../application/listener/UserAuthenticatedEventListener.java
@Component
@RequiredArgsConstructor
public class UserAuthenticatedEventListener {
    private final RegisterMemberUseCase registerMemberUseCase;

    @ApplicationModuleListener  // Spring Modulith 제공
    public void handleUserAuthenticated(UserAuthenticatedEvent event) {
        // 트랜잭션 커밋 후 비동기 실행
        // EVENT_PUBLICATION 테이블에 자동 기록 (재시도 보장)

        registerMemberUseCase.registerMember(new RegisterCommand(
            event.authSub(),
            event.email(),
            generateNickname()  // User_XXXX 형식
        ));
    }
}
```

`@ApplicationModuleListener`의 장점:
1. **트랜잭션 분리**: 발행자의 트랜잭션 커밋 후 실행
2. **이벤트 영속화**: `EVENT_PUBLICATION` 테이블에 저장
3. **자동 재시도**: 실패 시 재시도 보장
4. **MSA 준비**: Kafka로 전환 시 리스너만 변경하면 됨

#### MSA 전환 시 이벤트 브로커 사용

```java
// Kafka Producer 설정으로 변경
@Configuration
public class KafkaProducerConfig {
    @Bean
    public KafkaTemplate<String, UserAuthenticatedEvent> kafkaTemplate() {
        return new KafkaTemplate<>(producerFactory());
    }
}

// 이벤트 발행 (코드는 거의 동일)
@Service
public class LoginService {
    private final KafkaTemplate<String, UserAuthenticatedEvent> kafkaTemplate;

    public void login(...) {
        kafkaTemplate.send("user.authenticated", event);
    }
}

// 이벤트 구독 (다른 서비스)
@KafkaListener(topics = "user.authenticated")
public void handle(UserAuthenticatedEvent event) {
    registerMemberUseCase.registerMember(...);
}
```

### 의존성 제어: Gradle + ArchUnit

#### Gradle 의존성 규칙

각 BC 모듈의 `build.gradle.kts`에서 의존성을 명시적으로 제어합니다:

```kotlin
// bc/catalog/build.gradle.kts
dependencies {
    // BC 모듈
    implementation(project(":bc:shared"))        // OK - 공통 커널

    // Support 모듈
    implementation(project(":support:jpa"))      // OK - 기술 지원
    implementation(project(":support:web"))      // OK
    implementation(project(":support:common"))   // OK

    // 다른 BC는 금지!
    // implementation(project(":bc:member"))     // 컴파일 에러
    // implementation(project(":bc:core"))       // 컴파일 에러

    // Spring Modulith
    implementation("org.springframework.modulith:spring-modulith-core:1.3.1")
    implementation("org.springframework.modulith:spring-modulith-jpa:1.3.1")
}
```

이렇게 하면 실수로 다른 BC를 의존하려 하면 컴파일 단계에서 차단됩니다.

#### ArchUnit으로 규칙 강제

Gradle은 모듈 레벨 의존성을 제어하지만, 패키지 레벨 규칙은 ArchUnit으로 강제합니다:

```java
// bc/catalog/.../ArchitectureTest.java
@AnalyzeClasses(packages = "app.giftify.catalog")
public class ArchitectureTest {

    @ArchTest
    static final ArchRule no_cross_bc_dependencies =
        noClasses()
            .that().resideInAPackage("..catalog..")
            .should().dependOnClassesThat()
            .resideInAnyPackage("..member..", "..core..", "..settlement..");

    @ArchTest
    static final ArchRule domain_should_not_depend_on_infrastructure =
        noClasses()
            .that().resideInAPackage("..domain..")
            .should().dependOnClassesThat()
            .resideInAnyPackage("..adapter..", "org.springframework..");

    @ArchTest
    static final ArchRule controllers_should_only_use_usecases =
        classes()
            .that().resideInAPackage("..adapter.in.web..")
            .should().onlyAccessClassesThat()
            .resideInAnyPackage("..port.in..", "..dto..", "java..", "org.springframework..");
}
```

이 테스트는 CI/CD 파이프라인에서 자동 실행되어, 아키텍처 위반을 즉시 감지합니다.

### 공유 모듈 관리: `bc/shared`의 비대화 방지

`bc/shared`는 편리하지만, 모든 공통 코드를 여기에 넣으면 "Big Ball of Mud"가 됩니다.

#### 허용 기준

`bc/shared`에 들어갈 수 있는 것:
1. **도메인 이벤트**: `UserAuthenticatedEvent`, `PaymentCompletedEvent` 등
2. **공통 값 객체**: `Money`, `Address`, `PhoneNumber` 등
3. **공통 예외**: `DomainException`, 공통 에러코드
4. **Port 인터페이스**: BC 간 조회용 (선택적)

`bc/shared`에 들어가면 안 되는 것:
1. 특정 BC의 도메인 로직
2. 기술 유틸리티 (→ `support/common`)
3. Spring 설정 (→ `support/*`)

#### 실제 구조

```
bc/shared/
└── src/main/java/app/giftify/shared/
    ├── domain/
    │   ├── vo/
    │   │   ├── Money.java
    │   │   ├── Address.java
    │   │   └── PhoneNumber.java
    │   ├── exception/
    │   │   ├── DomainException.java
    │   │   └── ErrorCode.java
    │   └── port/
    │       └── MemberQueryPort.java     # BC 간 조회용 (선택)
    │
    └── event/
        ├── UserAuthenticatedEvent.java
        ├── PaymentCompletedEvent.java
        └── FundingCompletedEvent.java
```

### 테스트 전략: 모듈 경계 검증

#### 1. Spring Modulith 모듈 구조 검증

```java
@Test
void verify_module_structure() {
    ApplicationModules modules = ApplicationModules.of(Application.class);
    modules.verify();  // 모듈 간 의존성 자동 검증
}
```

#### 2. Contract Test (BC 간 계약 검증)

Port 인터페이스는 BC 간 "계약"이므로, 계약을 깨뜨리지 않는지 테스트합니다:

```java
@Test
void memberPort_should_return_valid_member_info() {
    // Arrange
    MemberPort memberPort = new MemberApiAdapter(getMemberUseCase);
    Long memberId = 1L;

    // Act
    MemberInfo result = memberPort.findById(memberId);

    // Assert - 계약 검증
    assertThat(result).isNotNull();
    assertThat(result.id()).isEqualTo(memberId);
    assertThat(result.nickname()).isNotBlank();
    assertThat(result.email()).isNotBlank();
}
```

#### 3. 이벤트 발행/구독 테스트

```java
@SpringBootTest
class UserAuthenticatedEventIntegrationTest {

    @Autowired
    private LoginService loginService;

    @Autowired
    private MemberRepository memberRepository;

    @Test
    void when_new_user_login_then_member_is_created() {
        // Given
        LoginCommand command = new LoginCommand(validIdToken);

        // When
        loginService.login(command);

        // Then - 이벤트 리스너가 비동기로 Member 생성
        await().atMost(5, SECONDS).untilAsserted(() -> {
            Optional<Member> member = memberRepository.findByAuthSub(authSub);
            assertThat(member).isPresent();
        });
    }
}
```

### 실전 적용 시 주의사항

#### 1. Port 인터페이스 과다 생성 주의

모든 조회를 Port로 만들 필요는 없습니다. 같은 BC 내부에서는 직접 UseCase를 호출해도 됩니다.

**Good:**
```java
// 다른 BC에서 조회 → Port 필요
MemberInfo member = memberPort.findById(memberId);
```

**Overkill:**
```java
// 같은 BC 내부 조회 → Port 불필요
OrderInfo order = orderPort.findById(orderId);  // 과하다!
// 그냥 OrderRepository 직접 사용
```

#### 2. 이벤트는 "과거형"으로 명명

```java
// Good
UserAuthenticatedEvent
PaymentCompletedEvent
FundingExpiredEvent

// Bad
AuthenticateUserEvent  // 명령형 (X)
CompletePaymentEvent   // 명령형 (X)
```

이벤트는 "이미 발생한 사실"을 전달하므로 과거형이 적합합니다.

#### 3. 트랜잭션 경계 명확히

```java
@Service
@Transactional
public class OrderService {
    public void createOrder(CreateOrderCommand command) {
        // 이 트랜잭션 내에서는 Order BC만 수정
        Order order = Order.create(...);
        orderRepository.save(order);

        // 이벤트 발행 (트랜잭션 커밋 후 처리됨)
        eventPublisher.publishEvent(new OrderCreatedEvent(order.getId()));
    }
}
```

## 마무리

모듈러 모놀리스는 "청사진"이 아니라 "실행 가능한 코드"로 완성됩니다.

**핵심 원칙 요약:**
1. **BC 간 직접 참조 금지** - Port/Event로만 통신
2. **조회는 동기, 명령은 비동기** - MSA 전환 시에도 유효
3. **Gradle + ArchUnit으로 규칙 강제** - 사람의 의지가 아닌 도구로 검증
4. **Spring Modulith 활용** - 이벤트 영속화 + 재시도 보장

Giftify 프로젝트는 이러한 원칙들을 적용하여:
- 13개 모듈로 구성된 명확한 경계
- CI/CD에서 자동 실행되는 160+ 아키텍처 테스트
- MSA 전환 시 Adapter만 교체하면 되는 구조

를 달성했습니다.

**다음 단계:**
- API Gateway 도입 (라우팅 정책 분리)
- Spring Event → Kafka 마이그레이션 (확장성 확보)
- 첫 번째 BC 분리 (Payment 도메인 독립 서비스화)

모듈러 모놀리스는 "끝"이 아니라 "진화의 시작"입니다.

## 참고자료

- [Spring Modulith Reference](https://docs.spring.io/spring-modulith/reference/)
- [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html)
- [Hexagonal Architecture - Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)
- [Consumer-Driven Contracts - Martin Fowler](https://martinfowler.com/articles/consumerDrivenContracts.html)
- [Implementing Domain-Driven Design - Vaughn Vernon](https://www.informit.com/store/implementing-domain-driven-design-9780321834577)
- [Giftify Backend Repository](https://github.com/giftify/backend) (실제 구현 예시)
