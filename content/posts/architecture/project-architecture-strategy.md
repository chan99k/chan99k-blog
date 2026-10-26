---
title: "한 프로젝트에 세 가지 아키텍처: Architecture by Capability 전략"
summary: "Giftify 백엔드 프로젝트는 모든 모듈에 획일적인 아키텍처를 강제하지 않습니다. 대신 각 비즈니스 도메인의 복잡도와 특성에 따라 Hexagonal, Vertical Slice, Pragmatic Layered 아키텍처를 혼용합니다. 이 글에서는 왜 이런 선택을 했는지, 각 아키텍처를 언제 적용하는지, 그리고 실제 코드 구조를 통해 어떻게 공존시키는지 공유합니다."
publishedAt: 2026-02-27
category: architecture
tags: ["backend", "architecture", "hexagonal", "vertical-slice", "layered", "pragmatic"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-07-project-architecture-strategy.md"
---
## 요약

Giftify 백엔드 프로젝트는 모든 모듈에 획일적인 아키텍처를 강제하지 않습니다. 대신 각 비즈니스 도메인의 복잡도와 특성에 따라 Hexagonal, Vertical Slice, Pragmatic Layered 아키텍처를 혼용합니다. 이 글에서는 왜 이런 선택을 했는지, 각 아키텍처를 언제 적용하는지, 그리고 실제 코드 구조를 통해 어떻게 공존시키는지 공유합니다.

---

## 문제: 모든 도메인에 같은 아키텍처를 강제할 수 있는가?

### 전통적인 접근법의 한계

대부분의 프로젝트는 하나의 아키텍처 패턴을 선택하고 모든 모듈에 적용합니다:

```
전체 프로젝트 = Layered Architecture
또는
전체 프로젝트 = Hexagonal Architecture
또는
전체 프로젝트 = Clean Architecture
```

**문제점:**

| 시나리오 | 문제 |
|---------|------|
| 복잡한 도메인을 Layered로 | 비즈니스 로직이 Service 레이어에 분산, 테스트 어려움 |
| 단순 CRUD를 Hexagonal로 | 과도한 추상화, 개발 속도 저하, 러닝 커브 증가 |
| 독립적 기능을 Layered로 | 계층 간 결합도로 인한 변경 영향 범위 확대 |

### 우리의 관찰

Giftify 프로젝트를 분석한 결과:

| 모듈 | 복잡도 | 변경 빈도 | 외부 의존성 | 팀 익숙도 |
|------|--------|----------|-----------|----------|
| Payment | 높음 | 높음 (PG 변경) | 높음 (Toss, Stripe) | 중간 |
| Member | 낮음 | 낮음 | 낮음 (DB만) | 높음 |
| Auth | 중간 | 중간 | 중간 (Auth0) | 높음 |

**결론:** "One Size Fits All" 접근은 비효율적이다. 도메인별로 **가장 적합한** 아키텍처를 선택해야 한다.

---

## 해결책: Architecture by Capability

### 핵심 원칙

```
아키텍처 = f(복잡도, 변경_빈도, 외부_의존성, 팀_역량)
```

우리는 세 가지 아키텍처 패턴을 혼용합니다:

1. **Hexagonal Architecture** (Payment): 복잡한 비즈니스 로직, 외부 시스템 격리 필요
2. **Pragmatic Layered** (Member): 단순 CRUD, 빠른 개발 속도 우선
3. **Vertical Slice** (Auth): 독립적 기능, 기능별 응집도 강조

---

## 1. Payment 모듈: Hexagonal Architecture

### 왜 Hexagonal인가?

결제 시스템은 프로젝트에서 가장 복잡한 도메인입니다:

- **복잡한 상태 전이**: PENDING → PAID → REFUNDED / CANCELED
- **외부 시스템 의존**: Toss PG, Stripe (언제든 교체 가능성)
- **Rich Business Logic**: 결제 가능 검증, 부분 환불, 취소 실패 처리
- **높은 테스트 격리 필요**: 외부 PG 없이 도메인 로직 단위 테스트

### 구조

```
payment/
├── domain/                 # 순수 Java, 외부 의존성 Zero
│   ├── Payment.java        # Rich Domain Model
│   ├── PaymentHistory.java
│   └── PaymentStatus.java
├── application/            # Use Cases & Ports
│   ├── inbound/
│   │   ├── CreatePaymentUseCase.java
│   │   └── CancelPaymentUseCase.java
│   ├── outbound/
│   │   ├── PaymentRepository.java  (Interface)
│   │   └── PaymentGateway.java     (Interface)
│   └── CreatePaymentService.java   # Orchestrator
└── adapter/                # Infrastructure
    ├── inbound/web/
    │   └── PaymentController.java
    └── outbound/
        ├── jpa/
        │   └── PaymentRepositoryAdapter.java
        └── pg/
            └── TossPaymentGatewayAdapter.java
```

### 의존성 방향

```
         Controller
             ↓
     CreatePaymentService
             ↓
    CreatePaymentUseCase (Interface)
             ↑
             |
        Payment (Domain)
             ↓
    PaymentRepository (Interface)
             ↑
             |
  JpaPaymentRepository (Adapter)
```

**핵심:** 화살표가 모두 도메인을 향함 (의존성 역전)

### 코드 예시

```java
// Domain (Pure Java)
public class Payment extends BaseDomainModel {

    private PaymentStatus status;
    private Money paidAmount;

    public void markAsPaid(String paymentKey, String approveCode, LocalDateTime paidAt) {
        if (!PaymentEventType.PAID.canApply(this.status)) {
            throw new PaymentException(NOT_PAYABLE);
        }
        this.status = PaymentStatus.PAID;
        this.paidAt = paidAt;

        registerEvent(new PaymentSucceededEvent(...));
    }
}

// Application (Port)
public interface PaymentRepository {
    Optional<Payment> findById(Long id);
    Payment save(Payment payment);
}

// Adapter (Infrastructure)
@Component
@RequiredArgsConstructor
public class PaymentRepositoryAdapter implements PaymentRepository {

    private final JpaPaymentRepository jpaRepository;

    @Override
    public Payment save(Payment payment) {
        JpaPayment entity = JpaPayment.from(payment);
        JpaPayment saved = jpaRepository.save(entity);
        return saved.toDomain();
    }
}
```

**장점:**
- PG사 교체 시 Adapter만 변경
- 도메인 로직 단위 테스트 (Mocking 불필요)
- Spring, JPA 없이 도메인 검증 가능

---

## 2. Member 모듈: Pragmatic Layered Architecture

### 왜 Layered인가?

회원 도메인은 전형적인 CRUD입니다:

- **단순한 비즈니스 로직**: 생성, 조회, 수정, 삭제
- **낮은 변경 빈도**: 한번 정의되면 거의 변경 없음
- **최소 외부 의존**: DB만 사용
- **팀 익숙도**: 가장 보편적인 패턴

### 구조

```
member/
├── controller/             # Presentation
│   └── MemberController.java
├── service/                # Business Logic
│   └── MemberService.java
├── repository/             # Data Access
│   └── MemberRepository.java (JpaRepository)
└── domain/                 # Anemic Entity
    └── Member.java         # JPA Entity + Lombok
```

### 코드 예시

```java
// Domain (Anemic Entity)
@Entity
@Table(name = "members")
@Getter @Setter
@NoArgsConstructor
public class Member {

    @Id
    @GeneratedValue(strategy = IDENTITY)
    private Long id;

    @Column(unique = true, nullable = false)
    private String email;

    @Column(nullable = false)
    private String nickname;

    private LocalDateTime createdAt;
}

// Service (Business Logic)
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class MemberService {

    private final MemberRepository memberRepository;

    public MemberResponse getMe(Long memberId) {
        Member member = memberRepository.findById(memberId)
            .orElseThrow(() -> new MemberException(MEMBER_NOT_FOUND));

        return MemberResponse.from(member);
    }

    @Transactional
    public void updateNickname(Long memberId, String nickname) {
        Member member = memberRepository.findById(memberId)
            .orElseThrow();

        member.setNickname(nickname);
    }
}

// Controller (Delegation)
@RestController
@RequestMapping("/api/v2/members")
@RequiredArgsConstructor
public class MemberController {

    private final MemberService memberService;

    @GetMapping("/me")
    public ResponseEntity<MemberResponse> getMe(@AuthenticationPrincipal Long memberId) {
        return ResponseEntity.ok(memberService.getMe(memberId));
    }
}
```

**장점:**
- 직관적, 학습 곡선 낮음
- 빠른 개발 속도
- Boilerplate 최소화

**단점:**
- 복잡한 비즈니스 로직 추가 시 Service 비대화
- 테스트 시 DB 의존성

---

## 3. Auth 모듈: Vertical Slice Architecture

### 왜 Vertical Slice인가?

인증 로직은 기능별로 독립적입니다:

- **기능 간 독립성**: 로그인, 로그아웃, 토큰 재발급 서로 무관
- **낮은 공유 로직**: 각 기능이 자체 검증 로직 보유
- **빠른 기능 추가**: 새 Slice 추가만으로 기능 확장

### 구조

```
auth/
├── global/                 # 공통 유틸리티
│   ├── jwt/
│   └── exception/
├── login/                  # [Slice 1] 로그인
│   ├── LoginController.java
│   ├── LoginService.java
│   ├── LoginRequest.java
│   └── LoginResponse.java
├── logout/                 # [Slice 2] 로그아웃
│   ├── LogoutController.java
│   └── LogoutService.java
└── refresh/                # [Slice 3] 토큰 재발급
    ├── RefreshController.java
    └── RefreshService.java
```

### 코드 예시

```java
// login/ 슬라이스
@RestController
@RequestMapping("/api/v2/auth")
@RequiredArgsConstructor
public class LoginController {

    private final LoginService loginService;

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(@RequestBody LoginRequest request) {
        return ResponseEntity.ok(loginService.login(request));
    }
}

@Service
@RequiredArgsConstructor
public class LoginService {

    private final Auth0Client auth0Client;
    private final MemberRepository memberRepository;
    private final JwtTokenProvider jwtTokenProvider;

    @Transactional
    public LoginResponse login(LoginRequest request) {
        // 1. Auth0 idToken 검증
        Auth0User auth0User = auth0Client.validateToken(request.idToken());

        // 2. 회원 조회 또는 생성
        Member member = memberRepository.findByAuth0Id(auth0User.sub())
            .orElseGet(() -> memberRepository.save(
                Member.createFromAuth0(auth0User)
            ));

        // 3. JWT 토큰 발급
        String accessToken = jwtTokenProvider.generateAccessToken(member.getId());

        return new LoginResponse(member.getId(), accessToken);
    }
}
```

**장점:**
- 기능 추가/삭제 시 다른 Slice 영향 없음
- 응집도 높음 (관련 코드가 한 패키지에)
- 코드 탐색 용이

**단점:**
- 공통 로직 중복 가능성 (global/ 로 추출)
- 계층 간 경계 불명확

---

## 아키텍처 의사결정 플로우차트

```
새 기능 추가 시:

Q1: 비즈니스 로직이 복잡한가? (상태 전이, 복잡한 검증)
├─ Yes
│   Q2: 외부 시스템 의존성이 높은가? (PG, 외부 API)
│   ├─ Yes → Hexagonal Architecture (예: Payment)
│   └─ No → Clean Architecture 또는 Hexagonal (예: Order)
└─ No
    Q3: 기능 간 독립성이 높은가?
    ├─ Yes → Vertical Slice Architecture (예: Auth)
    └─ No → Pragmatic Layered Architecture (예: Member, CRUD)
```

---

## 아키텍처 혼용 시 주의사항

### 1. 모듈 간 통신 규칙

```
bc/{도메인}/  간에는 직접 import 금지

✅ 허용:
  - Port Interface 의존 (동기)
  - Spring Event 발행/구독 (비동기)

❌ 금지:
  - bc/order → bc/member 직접 import
  - Cross-schema JOIN
```

### 2. 공통 모듈 (shared/)

```
shared/
├── domain/
│   └── vo/
│       └── Money.java      # 모든 BC에서 사용
└── event/
    └── DomainEvent.java
```

**원칙:** shared는 기술적 유틸만, 비즈니스 로직은 각 BC에

### 3. 컨벤션 통일

```
모든 아키텍처에서 공통:
- UseCase 네이밍: {Action}{Domain}UseCase
- DTO 네이밍: *Request, *Response, *Command
- 에러 처리: {Domain}Exception + {Domain}ErrorCode
```

---

## 실무에서 얻은 교훈

### 1. 아키텍처는 수단이지 목적이 아니다

```
잘못된 질문: "우리 프로젝트의 아키텍처는 무엇인가?"
올바른 질문: "이 도메인에 가장 적합한 아키텍처는 무엇인가?"
```

### 2. 팀의 학습 곡선 고려

- Payment (Hexagonal)를 먼저 구현하여 팀이 학습
- Member (Layered)는 신입도 빠르게 기여 가능
- Auth (Vertical Slice)는 중급 이상 담당

### 3. 점진적 진화 허용

```
Member가 복잡해지면?
→ 단계적으로 Hexagonal로 리팩터링
→ "Big Bang" 전환은 위험
```

### 4. 문서화의 중요성

각 모듈의 README.md에 명시:

```markdown
# bc/payment

**Architecture:** Hexagonal (Ports & Adapters)
**Reason:** 복잡한 상태 전이, PG 교체 가능성
**Domain Model:** Rich (비즈니스 로직 포함)
```

---

## 마무리

### 달성한 것

1. **도메인별 최적화**: 각 BC에 가장 적합한 아키텍처 적용
2. **개발 속도**: 단순 도메인은 Layered로 빠르게, 복잡한 도메인은 Hexagonal로 안전하게
3. **유지보수성**: 변경 영향 범위 최소화 (Slice, Hexagonal)
4. **팀 생산성**: 역량에 따라 적절한 모듈 배분

### 핵심 메시지

> "Architecture by Capability: 모든 도메인에 같은 옷을 입히지 말고, 맞는 옷을 입혀라."

### 다음 단계

1. **ArchUnit 도입**: 아키텍처 규칙 자동 검증
2. **Spring Modulith**: 모듈 간 의존성 가시화
3. **ADR 작성**: Architecture Decision Records로 의사결정 기록

---

## 참고자료

### Hexagonal Architecture
- [Alistair Cockburn - Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture/)
- [Netflix - Ready for changes with Hexagonal Architecture](https://netflixtechblog.com/ready-for-changes-with-hexagonal-architecture-b315ec967749)

### Vertical Slice Architecture
- [Jimmy Bogard - Vertical Slice Architecture](https://jimmybogard.com/vertical-slice-architecture/)
- [CodeOpinion - Refactoring to Vertical Slices](https://codeopinion.com/refactoring-to-vertical-slices/)

### Clean Architecture 계열
- [Robert C. Martin - Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html)
- [Herberto Graça - Explicit Architecture](https://herbertograca.com/2017/11/16/explicit-architecture-01-ddd-hexagonal-onion-clean-cqrs-how-i-put-it-all-together/)

### 실무 사례
- [Simon Brown - Modular Monoliths](https://www.youtube.com/watch?v=5OjqD-ow8GE)
- [Spring Modulith Documentation](https://docs.spring.io/spring-modulith/reference/)

---

**작성:** 2026년 2월 27일
**프로젝트:** Giftify Backend
**기술 스택:** Java 21, Spring Boot 3, Modular Monolith, Spring Modulith
