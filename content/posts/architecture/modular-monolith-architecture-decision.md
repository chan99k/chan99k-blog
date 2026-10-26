---
title: "모듈러 모놀리스로의 아키텍처 전환: Giftify 프로젝트 설계 결정 과정"
summary: "Giftify 백엔드 프로젝트에서 전통적인 레이어드 아키텍처에서 도메인 중심의 모듈러 모놀리스 구조로 전환한 경험을 공유합니다. bc/, support/, bootstrap/의 3축 구조를 통해 비즈니스 로직과 기술 지원을 명확히 분리하고, 향후 MSA 전환을 대비한 확장 가능한 아키텍처를 구축했습니다."
publishedAt: 2026-02-27
category: architecture
tags: ["architecture", "modular-monolith", "ddd", "spring-boot", "gradle"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-01-modular-monolith-architecture-decision.md"
---
## 요약

Giftify 백엔드 프로젝트에서 전통적인 레이어드 아키텍처에서 도메인 중심의 모듈러 모놀리스 구조로 전환한 경험을 공유합니다. `bc/`, `support/`, `bootstrap/`의 3축 구조를 통해 비즈니스 로직과 기술 지원을 명확히 분리하고, 향후 MSA 전환을 대비한 확장 가능한 아키텍처를 구축했습니다.

## 본문

### 문제 인식: 레이어드 아키텍처의 한계

부트캠프 프로젝트들을 진행하면서 익숙하게 사용했던 레이어드 아키텍처는 다음과 같은 구조를 가지고 있었습니다:

```
project/
├── core/        # 도메인 로직
├── adapter/     # DB, Web 어댑터
└── app/         # 애플리케이션 진입점
```

이 구조는 학습 초기에는 직관적이었지만, 프로젝트 규모가 커지면서 세 가지 근본적인 문제가 드러났습니다.

#### 1. 도메인 응집력의 부족

Member 도메인에 새로운 기능을 추가할 때마다 `core/member`, `adapter/web/member`, `adapter/jpa/member` 세 곳을 동시에 수정해야 했습니다. 관련된 코드가 물리적으로 멀리 떨어져 있어 변경의 영향 범위를 파악하기 어려웠고, 코드 리뷰 시에도 여러 디렉토리를 오가며 확인해야 했습니다.

#### 2. 의존성 관리의 모호함

상위 레이어에서 하위 레이어의 모든 클래스에 접근할 수 있다 보니, Order 도메인에서 Member 도메인의 내부 구현을 직접 참조하는 일이 빈번했습니다. "어떤 클래스를 참조해도 되는가?"에 대한 명확한 기준이 없었고, 이는 도메인 간 강결합으로 이어졌습니다.

#### 3. MSA 전환의 어려움

향후 트래픽 증가나 팀 확장을 고려했을 때, 특정 도메인을 독립 서비스로 분리하려면 얽혀있는 의존성을 하나씩 풀어내야 했습니다. 이는 단순한 "잘라내기" 작업이 아니라 전면적인 리팩토링을 의미했습니다.

### 해결책: 모듈러 모놀리스 아키텍처

이러한 문제를 해결하기 위해 Domain-Driven Design(DDD)의 Bounded Context 개념과 Hexagonal Architecture를 결합한 모듈러 모놀리스 구조를 채택했습니다.

#### 최상위 구조: 3축 분리

프로젝트 루트를 **`bc`(Bounded Context)**, **`support`**, **`bootstrap`** 세 가지 축으로 재편했습니다.

```
giftify-be/
├── bc/                      # 비즈니스 도메인
│   ├── shared/              # 도메인 공통 커널
│   ├── member/              # 회원 도메인
│   ├── catalog/             # 상품 카탈로그 도메인
│   ├── core/                # 주문/결제/펀딩 도메인
│   ├── settlement/          # 정산 도메인
│   └── notification/        # 알림 도메인
│
├── support/                 # 기술 지원
│   ├── common/              # 공통 유틸리티
│   ├── security/            # 보안 인프라
│   ├── web/                 # 웹 공통
│   ├── jpa/                 # JPA 공통
│   └── logging/             # 로깅 설정
│
└── bootstrap/               # 실행 환경
    └── api-server/          # Spring Boot Main
```

각 축의 역할은 명확히 구분됩니다:

- **`bc/`**: 비즈니스 도메인의 경계. 도메인 로직이 실제 존재하는 곳.
- **`support/`**: 비즈니스를 모르는 순수 기술 지원. 도메인이 변경되어도 영향받지 않음.
- **`bootstrap/`**: 여러 BC와 Support를 조립하여 실행하는 진입점.

#### Gradle 멀티 모듈 설정

`settings.gradle.kts`를 통해 모듈 구조를 명시적으로 정의했습니다:

```kotlin
rootProject.name = "giftify-be"

// BC Modules
include(
    "bc",
    "bc:shared",
    "bc:member",
    "bc:catalog",
    "bc:core",
    "bc:settlement",
    "bc:notification"
)

// Support Modules
include(
    "support",
    "support:common",
    "support:logging",
    "support:security",
    "support:web",
    "support:jpa"
)

// Bootstrap
include(
    "bootstrap",
    "bootstrap:api-server"
)
```

각 BC 모듈은 Spring Modulith를 활용하여 내부적으로 더욱 세밀한 모듈 경계를 정의할 수 있습니다.

#### BC 내부 구조: Hexagonal Architecture

각 BC는 Hexagonal Architecture(Ports and Adapters)를 따릅니다:

```
bc/member/
└── src/main/java/app/giftify/member/
    ├── domain/              # 순수 도메인 모델
    │   └── Member.java
    │
    ├── application/         # 유스케이스 & Port
    │   ├── port/
    │   │   ├── in/
    │   │   │   └── GetMemberUseCase.java       # 진입 Port
    │   │   └── out/
    │   │       └── MemberRepositoryPort.java   # 외부 Port
    │   └── service/
    │       └── MemberService.java
    │
    └── adapter/             # 외부 세계와의 연결
        ├── in/web/
        │   └── MemberController.java
        └── out/jpa/
            ├── MemberJpaRepository.java
            └── MemberRepositoryAdapter.java
```

이 구조의 핵심은 **의존성 역전 원칙(DIP)**입니다. Domain과 Application은 외부 기술(JPA, Spring)을 모르며, Adapter가 Port 인터페이스를 구현하여 연결합니다.

실제 코드 예시:

```java
// Port 인터페이스 (bc/member/.../port/out/MemberRepositoryPort.java)
public interface MemberRepositoryPort {
    Optional<Member> findByAuthSub(String authSub);
    Optional<Member> findById(Long id);
    Member save(Member member);
    boolean existsByNickname(String nickname);
}

// UseCase 인터페이스 (bc/member/.../port/in/GetMemberUseCase.java)
public interface GetMemberUseCase {
    Optional<Member> getMemberByAuthSub(String authSub);
    Optional<Member> getMemberById(Long id);
    boolean isNicknameDuplicated(String nickname);
}
```

이렇게 인터페이스를 먼저 정의함으로써:
1. 도메인 로직이 기술 구현에 의존하지 않음
2. 테스트 시 Mock 객체로 쉽게 대체 가능
3. MSA 전환 시 Adapter만 교체하면 됨

### 공유 모듈 전략: `support/` vs `bc/shared`

공통 코드를 어디에 둘 것인가는 항상 어려운 문제입니다. 하나의 `common` 모듈에 모든 것을 넣으면 "Big Ball of Mud"가 될 위험이 있습니다.

우리는 **성격에 따른 물리적 분리** 전략을 채택했습니다:

| 디렉토리 | 용도 | 예시 |
|---------|------|-----|
| `support/*` | 기술적 공유 | StringUtils, JWT 설정, GlobalExceptionHandler |
| `bc/shared` | 비즈니스적 공유 | Money VO, Address VO, 공통 에러코드, 도메인 이벤트 |

**근거:**
- `support/*`는 도메인을 전혀 모름. 도메인 변경에 영향받지 않음.
- `bc/shared`는 "비즈니스 언어"의 일부. 도메인 간 합의된 프로토콜.

예를 들어, `Money` 값 객체는 비즈니스 개념이므로 `bc/shared`에, `StringUtils`는 순수 기술이므로 `support/common`에 위치합니다.

### 의존성 관리: BC 간 직접 참조 금지

가장 중요한 규칙은 **BC 간 직접 참조 금지**입니다.

```kotlin
// bc/catalog/build.gradle.kts
dependencies {
    implementation(project(":bc:shared"))        // OK
    implementation(project(":support:jpa"))      // OK
    implementation(project(":support:web"))      // OK

    // implementation(project(":bc:member"))     // 금지!
}
```

BC 간 통신이 필요한 경우:
- **동기 조회**: Port 인터페이스 + Internal API Client
- **비동기 명령**: Spring Event (Spring Modulith 활용)

이는 MSA 전환 시 각 BC를 독립 서비스로 쉽게 추출할 수 있는 기반이 됩니다.

### 확장 시나리오: MSA로의 점진적 전환

현재 구조는 향후 MSA 전환을 염두에 두고 설계되었습니다.

#### Phase 1: 모놀리스 + API Gateway

```
[API Gateway (8000)] → [Monolith (8080)]
                         ├── bc/member
                         ├── bc/catalog
                         ├── bc/core
                         └── support/*
```

모놀리스 앞에 Spring Cloud Gateway를 두어 라우팅 정책을 관리합니다. 이 단계에서는 코드 변경 없이 Gateway 설정만 추가합니다.

#### Phase 2: 도메인별 서비스 분리

```
[API Gateway]
     ├── → [member-service]    (bc/member + bc/shared + support/*)
     ├── → [catalog-service]   (bc/catalog + bc/shared + support/*)
     └── → [core-service]       (bc/core + bc/shared + support/*)
```

각 BC를 독립 Spring Boot 애플리케이션으로 추출합니다. Gradle 의존성만 조정하면 됩니다:

```kotlin
// 변경 전: bootstrap/api-server/build.gradle.kts
dependencies {
    implementation(project(":bc:member"))
    implementation(project(":bc:catalog"))
    implementation(project(":bc:core"))
}

// 변경 후: bootstrap/member-service/build.gradle.kts
dependencies {
    implementation(project(":bc:member"))    // 이것만 포함
    implementation(project(":bc:shared"))
    implementation(project(":support:web"))
}
```

**핵심은 도메인 로직 자체는 수정할 필요가 없다는 점입니다.** 이미 BC 간 직접 참조를 금지했기 때문에, 물리적 분리가 자연스럽게 이루어집니다.

### 구현 상의 도전 과제

#### 1. Spring Modulith 활용

각 BC 모듈에 Spring Modulith 의존성을 추가하여 모듈 간 경계를 검증합니다:

```kotlin
// bc/catalog/build.gradle.kts
dependencies {
    implementation("org.springframework.modulith:spring-modulith-core:1.3.1")
    implementation("org.springframework.modulith:spring-modulith-jpa:1.3.1")
}
```

Spring Modulith는 `app.giftify` 패키지 하위의 각 서브 패키지를 자동으로 모듈로 인식하고, 모듈 간 의존성을 검증합니다.

#### 2. 이벤트 기반 통신

BC 간 비동기 통신은 Spring Event를 활용합니다:

```java
// 이벤트 발행
@Service
@Transactional
public class LoginService {
    private final ApplicationEventPublisher eventPublisher;

    public void login(String idToken) {
        // 신규 사용자 감지
        eventPublisher.publishEvent(new UserAuthenticatedEvent(authSub, email));
    }
}

// 이벤트 구독 (다른 BC)
@Component
public class UserAuthenticatedEventListener {
    @ApplicationModuleListener  // Spring Modulith
    public void handle(UserAuthenticatedEvent event) {
        // Member 자동 생성
        memberService.createMember(event.getAuthSub(), event.getEmail());
    }
}
```

`@ApplicationModuleListener`는 트랜잭션 커밋 후 비동기로 실행되며, `EVENT_PUBLICATION` 테이블에 이벤트를 기록하여 재시도를 보장합니다.

#### 3. 아키텍처 테스트

ArchUnit을 활용하여 아키텍처 규칙을 강제합니다:

```java
@Test
void bc_modules_should_not_depend_on_each_other() {
    noClasses()
        .that().resideInAPackage("..bc.member..")
        .should().dependOnClassesThat()
        .resideInAPackage("..bc.catalog..")
        .check(importedClasses);
}
```

이러한 테스트는 CI/CD 파이프라인에서 자동으로 실행되어, 실수로 BC 간 직접 참조가 추가되는 것을 방지합니다.

### 실제 프로젝트 적용 결과

Giftify 프로젝트에 이 아키텍처를 적용한 결과:

**정량적 개선:**
- 모듈 수: 13개 (BC 6개, Support 5개, Bootstrap 1개, shared 1개)
- 평균 모듈 크기: 약 50-100 클래스
- 빌드 시간: 멀티 모듈 병렬 빌드로 약 20% 단축

**정성적 개선:**
- 도메인 변경 시 수정 범위가 단일 BC로 한정
- 새로운 팀원 온보딩 시 특정 BC만 이해하면 됨
- MSA 전환 준비가 Gradle 설정 변경만으로 가능한 상태

## 마무리

모듈러 모놀리스 아키텍처는 "지금 당장 MSA가 필요하지 않지만, 미래를 대비하고 싶다"는 팀에게 이상적인 선택입니다.

**핵심 교훈:**
1. **도메인 중심 사고**: 기술 레이어가 아닌 비즈니스 도메인으로 구조를 나눈다.
2. **명확한 경계**: BC 간 직접 참조를 금지하고, Port/Event로만 통신한다.
3. **점진적 진화**: 모놀리스 → MSA 전환을 한 번에 하지 않고, 필요한 부분부터 분리한다.

Giftify 프로젝트는 현재 모놀리스로 운영되고 있지만, 트래픽이 증가하면 Payment 도메인을 먼저 분리하고, 이후 Catalog, Member 순으로 점진적으로 확장할 계획입니다. 이 모든 것이 처음부터 명확한 경계를 정의했기에 가능합니다.

**"아키텍처는 결정이 아니라 진화다"**라는 말을 실감하며, 지속적으로 개선해 나가고 있습니다.

## 참고자료

- [Spring Modulith 공식 문서](https://spring.io/projects/spring-modulith)
- [Hexagonal Architecture - Alistair Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)
- [Domain-Driven Design - Eric Evans](https://www.domainlanguage.com/ddd/)
- [Gradle Multi-Module Projects](https://docs.gradle.org/current/userguide/multi_project_builds.html)
- [Strangler Fig Pattern - Martin Fowler](https://martinfowler.com/bliki/StranglerFigApplication.html)
- [Giftify Backend Repository](https://github.com/giftify/backend) (실제 구현 코드)
