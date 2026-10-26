---
title: "Spring Security 인증 어노테이션 아키텍처: @CurrentMemberId와 @CurrentAuthSub 설계"
summary: "Spring Security의 @AuthenticationPrincipal SpEL 기능을 활용하여 도메인 특화 인증 어노테이션을 설계한 경험을 공유합니다. JWT 기반 Auth0 인증 시스템에서 가입자와 미가입자를 구분하여 처리하고, Controller 파라미터에 필요한 값만 명시적으로 주입받는 패턴을 구현했습니다. Spring Security를 우회하지 않고 확장하는 방식으로 타입 안전성과 코드 가독성을 동시에 확보한 아키텍처 설계 과정을 상세히 다룹니다."
publishedAt: 2026-02-27
category: security
tags: ["spring security", "auth0", "userdetails", "spel", "authentication", "spring boot"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-24-authentication-annotation-architecture.md"
---
## 요약

Spring Security의 `@AuthenticationPrincipal` SpEL 기능을 활용하여 도메인 특화 인증 어노테이션을 설계한 경험을 공유합니다. JWT 기반 Auth0 인증 시스템에서 가입자와 미가입자를 구분하여 처리하고, Controller 파라미터에 필요한 값만 명시적으로 주입받는 패턴을 구현했습니다. Spring Security를 우회하지 않고 **확장**하는 방식으로 타입 안전성과 코드 가독성을 동시에 확보한 아키텍처 설계 과정을 상세히 다룹니다.

---

## 본문

### 1. 문제 인식: 인증 정보 주입의 두 가지 과제

Giftify 프로젝트는 Auth0를 인증 제공자로 사용하는 SPA 아키텍처를 채택했습니다. 백엔드에서 인증 정보를 다루면서 두 가지 주요 과제에 직면했습니다:

#### 1.1 가입자와 미가입자의 구분

Auth0 로그인에 성공한 사용자가 서비스 회원가입을 완료했는지 구분해야 합니다:

```
Auth0 로그인 성공 (JWT 발급)
    │
    ├─ 회원가입 완료 → memberId 존재 → 일반 API 호출 가능
    └─ 회원가입 전 → memberId = null → 회원가입 API만 호출 가능
```

#### 1.2 Controller 파라미터의 명확성

대부분의 엔드포인트는 `memberId`만 필요한데, 전체 Principal을 주입받으면 불필요한 코드가 증가합니다:

```java
// 불편한 방식
@GetMapping("/me")
public ResponseEntity<?> getMe(@AuthenticationPrincipal MemberPrincipal principal) {
    Long memberId = principal.memberId();  // 추가 호출 필요
    return memberService.getById(memberId);
}

// 원하는 방식
@GetMapping("/me")
public ResponseEntity<?> getMe(@CurrentMemberId Long memberId) {
    return memberService.getById(memberId);  // 바로 사용
}
```

### 2. 설계 결정: Spring Security 확장 vs 우회

초기에는 다음과 같은 선택지를 검토했습니다:

#### 옵션 A: 커스텀 ArgumentResolver 구현

Spring MVC의 `HandlerMethodArgumentResolver`를 직접 구현하여 `@CurrentMemberId` 어노테이션을 처리하는 방식입니다.

```java
public class CurrentMemberIdArgumentResolver implements HandlerMethodArgumentResolver {
    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.hasParameterAnnotation(CurrentMemberId.class);
    }

    @Override
    public Object resolveArgument(...) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        MemberPrincipal principal = (MemberPrincipal) auth.getPrincipal();
        return principal.memberId();
    }
}
```

**단점**:
- Spring Security와 별개의 로직 (일관성 떨어짐)
- `@PreAuthorize` 등 Method Security와 통합 어려움
- 타입 안전성 검증 로직 추가 구현 필요

#### 옵션 B: @AuthenticationPrincipal + SpEL 활용 (채택)

Spring Security가 제공하는 `@AuthenticationPrincipal`의 SpEL expression 기능을 활용하는 방식입니다.

```java
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@AuthenticationPrincipal(expression = "memberId")
public @interface CurrentMemberId { }
```

**장점**:
- Spring Security 표준 기능 활용 (우회가 아닌 확장)
- Method Security와 자연스러운 통합
- 추가 설정 불필요 (SecurityContext 자동 활용)

**결정**: 옵션 B를 채택하여 Spring Security 생태계와의 호환성을 확보했습니다.

### 3. 구현: 3단계 아키텍처

#### 3.1 MemberPrincipal: UserDetails 구현체

Spring Security의 `UserDetails` 인터페이스를 구현하여 인증 체계에 통합합니다:

```java
public record MemberPrincipal(MemberInfo memberInfo) implements UserDetails {

    // 팩토리 메서드
    public static MemberPrincipal from(MemberInfo info) {
        return new MemberPrincipal(info);
    }

    /**
     * 미가입 사용자용 MemberPrincipal 생성.
     * Auth0 인증은 완료했지만 DB 회원가입은 하지 않은 상태.
     */
    public static MemberPrincipal forUnregistered(String authSub) {
        return new MemberPrincipal(MemberInfo.forUnregistered(authSub));
    }

    // SpEL에서 접근할 편의 메서드
    public Long memberId() { return memberInfo.memberId(); }
    public String authSub() { return memberInfo.authSub(); }
    public boolean isRegistered() { return memberInfo.isRegistered(); }

    // UserDetails 구현
    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        MemberRole role = memberInfo.role();
        if (role == null) return List.of();
        return List.of(new SimpleGrantedAuthority("ROLE_" + role.name()));
    }

    @Override
    public String getUsername() {
        return memberInfo.authSub();  // Auth0 sub를 username으로 사용
    }

    @Override
    public String getPassword() {
        return null;  // JWT 기반, 비밀번호 불필요
    }
}
```

**핵심 설계 포인트**:

1. **Record 사용**: 불변 객체로 스레드 안전성 보장
2. **MemberInfo 래핑**: 도메인 VO와 Spring Security Principal 분리
3. **미가입자 지원**: `forUnregistered()` 팩토리로 memberId=null인 Principal 생성
4. **편의 메서드**: SpEL에서 `principal.memberId()` 형태로 직접 접근

#### 3.2 커스텀 어노테이션: @CurrentMemberId와 @CurrentAuthSub

Spring Security의 SpEL 기능을 활용한 메타 어노테이션입니다:

```java
// 가입된 회원의 PK(Long)를 주입
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@AuthenticationPrincipal(expression = "memberId")
public @interface CurrentMemberId { }

// Auth0 식별자(String)를 주입 (미가입자도 값 있음)
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
@AuthenticationPrincipal(expression = "authSub")
public @interface CurrentAuthSub { }
```

**SpEL expression의 동작 원리**:

1. Spring Security가 SecurityContext에서 Principal을 가져옴
2. SpEL로 `principal.memberId()` 메서드 호출
3. 반환값을 Controller 파라미터에 주입

**커스텀 ArgumentResolver가 불필요한 이유**: Spring Security가 이미 `@AuthenticationPrincipal`을 위한 ArgumentResolver(`AuthenticationPrincipalArgumentResolver`)를 제공합니다.

#### 3.3 MemberPrincipalFilter: JWT → MemberPrincipal 변환

Spring Security OAuth2 ResourceServer가 JWT를 검증한 후, 이를 `MemberPrincipal`로 변환하는 필터입니다:

```java
@Component
public class MemberPrincipalFilter extends OncePerRequestFilter {

    private final MemberRepository memberRepository;

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain) throws ServletException, IOException {

        enrichSecurityContext();
        filterChain.doFilter(request, response);
    }

    private void enrichSecurityContext() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();

        // 1. 인증 정보가 없으면 스킵
        if (auth == null) {
            log.debug("No authentication - skipping");
            return;
        }

        // 2. Principal이 Jwt가 아니면 스킵 (이미 변환된 경우)
        if (!(auth.getPrincipal() instanceof Jwt jwt)) {
            log.debug("Principal is not Jwt - skipping");
            return;
        }

        // 3. JWT에서 authSub 추출 → DB 조회
        String authSub = jwt.getSubject();
        MemberInfo memberInfo = memberRepository.findByAuthSub(authSub)
            .orElseGet(() -> MemberInfo.forUnregistered(authSub));

        // 4. MemberPrincipal 생성 → SecurityContext 업데이트
        MemberPrincipal principal = MemberPrincipal.from(memberInfo);
        Authentication newAuth = new MemberAuthenticationToken(principal);
        SecurityContextHolder.getContext().setAuthentication(newAuth);
    }
}
```

**필터 동작 흐름**:

```
HTTP Request (Authorization: Bearer <JWT>)
    │
    ▼
[1] BearerTokenAuthenticationFilter (Spring Security)
    → JWT 서명 검증
    → SecurityContext에 Jwt 객체 저장
    │
    ▼
[2] MemberPrincipalFilter (커스텀)
    → Jwt에서 authSub 추출
    → DB에서 회원 조회
    → MemberPrincipal 생성 → SecurityContext 업데이트
    │
    ▼
[3] Controller
    → @CurrentMemberId / @CurrentAuthSub 사용 가능
```

### 4. 사용 패턴: 어노테이션 선택 기준

#### 4.1 @CurrentMemberId: 가입자 전용 API

회원가입을 완료한 사용자만 호출할 수 있는 엔드포인트에 사용합니다:

```java
@RestController
@RequestMapping("/api/v2/members")
public class MemberV2Controller {

    @GetMapping("/me")
    public ResponseEntity<MemberResponse> getMe(@CurrentMemberId Long memberId) {
        // memberId는 null이 될 수 없음 (가입자만 호출 가능)
        MemberInfo info = memberService.getById(memberId);
        return ResponseEntity.ok(MemberResponse.from(info));
    }

    @PatchMapping("/me")
    public ResponseEntity<MemberResponse> updateMe(
        @CurrentMemberId Long memberId,
        @RequestBody @Valid MemberUpdateRequest request) {
        MemberInfo updated = memberService.updateMember(memberId, request);
        return ResponseEntity.ok(MemberResponse.from(updated));
    }
}
```

**적용 대상**:
- 내 정보 조회/수정/삭제
- 주문 생성/조회
- 장바구니 관리
- 결제

#### 4.2 @CurrentAuthSub: 미가입자도 호출 가능한 API

Auth0 인증은 완료했지만 회원가입 전에도 호출할 수 있는 엔드포인트에 사용합니다:

```java
@RestController
@RequestMapping("/api/v2/members")
public class MemberV2Controller {

    @PostMapping("/signup")
    public ResponseEntity<MemberResponse> signup(
        @CurrentAuthSub String authSub,
        @RequestBody @Valid SignupRequest request) {
        // authSub로 신규 회원 생성
        MemberInfo created = memberService.signup(authSub, request);
        return ResponseEntity.status(201).body(MemberResponse.from(created));
    }

    @GetMapping("/check-registration")
    public ResponseEntity<RegistrationCheckResponse> checkRegistration(
        @CurrentAuthSub String authSub) {
        boolean registered = memberService.isRegistered(authSub);
        return ResponseEntity.ok(new RegistrationCheckResponse(registered));
    }
}
```

**적용 대상**:
- 회원가입
- 가입 여부 확인
- 초기 프로필 설정

#### 4.3 선택 기준표

| 엔드포인트 특성 | 사용할 어노테이션 | memberId 값 | authSub 값 |
|----------------|------------------|-------------|------------|
| 가입자 전용 | `@CurrentMemberId` | Not null | N/A |
| 미가입자도 호출 가능 | `@CurrentAuthSub` | null 가능 | Not null |
| 여러 필드 필요 | `@AuthenticationPrincipal MemberPrincipal` | 접근 가능 | 접근 가능 |

### 5. Progressive Profiling: 단계적 정보 수집

Giftify 프로젝트는 **Progressive Profiling** 패턴을 채택하여 사용자 경험을 개선했습니다.

#### 5.1 기존 방식의 문제점

```
[문제 시나리오]
1. Auth0 로그인 성공 → JWT 발급
2. 프론트엔드에서 /api/signup 호출 필요
3. (여기서 사용자가 이탈) ❌
4. DB에 회원 레코드 없음
→ Auth0에는 존재하지만 DB에는 없는 불일치 상태
```

#### 5.2 개선된 방식

```
[개선된 플로우]
1. Auth0 로그인 성공 → JWT 발급
2. 프론트엔드에서 /api/v2/auth/login 호출
3. 백엔드에서 UserAuthenticatedEvent 발행
4. 이벤트 리스너가 즉시 Member 생성 (닉네임: User_XXXX) ✅
5. 추가 정보는 /api/v2/members/me PATCH로 업데이트
→ Auth0와 DB 항상 일치, 단계적 정보 수집
```

**이벤트 기반 자동 생성**:

```java
@Component
@RequiredArgsConstructor
public class UserAuthenticatedEventListener {

    private final MemberService memberService;

    @ApplicationModuleListener
    public void handle(UserAuthenticatedEvent event) {
        String authSub = event.authSub();

        // authSub로 회원 조회 → 없으면 자동 생성
        if (!memberService.exists(authSub)) {
            memberService.createWithDefaults(
                authSub,
                event.email(),
                "User_" + generateRandomSuffix()  // 기본 닉네임
            );
        }
    }
}
```

이 패턴으로 다음과 같은 이점을 얻었습니다:

- Auth0와 DB 일관성 보장
- 사용자 이탈 시에도 데이터 무결성 유지
- 회원가입 플로우 단순화

### 6. Spring Security와의 관계: 확장, 우회가 아닌

#### 6.1 오해 해소

"커스텀 어노테이션을 만드는 것은 Spring Security를 우회하는 것 아닌가?"라는 오해가 있을 수 있습니다.

**실제로는 Spring Security 기능을 활용하는 것**입니다:

```
┌─────────────────────────────────────────────────────┐
│        Spring Security 기능 활용 현황                │
├─────────────────────────────────────────────────────┤
│                                                     │
│  MemberPrincipal                                    │
│  └─ implements UserDetails    ← SS 표준 인터페이스  │
│                                                     │
│  @CurrentMemberId                                   │
│  └─ @AuthenticationPrincipal  ← SS SpEL 기능        │
│                                                     │
│  MemberPrincipalFilter                              │
│  └─ SecurityContextHolder     ← SS 표준 API         │
│                                                     │
└─────────────────────────────────────────────────────┘
```

#### 6.2 이 구조의 장점

1. **Spring Security 생태계 호환**
   - `@PreAuthorize`, `@Secured` 등 Method Security 그대로 사용 가능
   - Security Filter Chain과 자연스럽게 통합

2. **타입 안전성**
   - Principal이 항상 `MemberPrincipal` 타입으로 보장됨
   - 잘못된 타입 캐스팅 위험 제거

3. **도메인 정보 통합**
   - `MemberInfo`의 모든 필드에 접근 가능
   - 도메인 VO와 보안 Principal 분리

4. **코드 간결성**
   - SpEL 표현식을 어노테이션으로 캡슐화
   - Controller 시그니처가 명확해짐

### 7. 테스트 전략

#### 7.1 단위 테스트: MemberPrincipal

```java
@Test
void forUnregistered_미가입자_Principal_생성() {
    // given
    String authSub = "auth0|123456";

    // when
    MemberPrincipal principal = MemberPrincipal.forUnregistered(authSub);

    // then
    assertThat(principal.isRegistered()).isFalse();
    assertThat(principal.memberId()).isNull();
    assertThat(principal.authSub()).isEqualTo(authSub);
}
```

#### 7.2 통합 테스트: Controller

Spring Security Test의 `@WithSecurityContext` 메커니즘을 활용한 테스트 어노테이션을 구현했습니다:

```java
@Target({ ElementType.METHOD, ElementType.TYPE })
@Retention(RetentionPolicy.RUNTIME)
@WithSecurityContext(factory = WithMockMemberPrincipalSecurityContextFactory.class)
public @interface WithMockMemberPrincipal {
    long memberId() default 1L;
    String authSub() default "auth0|test";
    MemberRole role() default MemberRole.USER;
}
```

**테스트 예시**:

```java
@SpringBootTest
@AutoConfigureMockMvc
class MemberV2ControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    @WithMockMemberPrincipal(memberId = 1L)
    void getMe_인증된_회원_정보_조회() throws Exception {
        mockMvc.perform(get("/api/v2/members/me"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.memberId").value(1))
            .andExpect(jsonPath("$.nickname").exists());
    }
}
```

### 8. 실전 팁

#### 8.1 null 처리 전략

`@CurrentMemberId`를 사용하는 엔드포인트에서 미가입자가 호출하면 `memberId`는 null입니다. 두 가지 처리 방식이 있습니다:

**방식 A: Controller에서 명시적 검증 (권장)**

```java
@GetMapping("/me")
public ResponseEntity<?> getMe(@CurrentMemberId Long memberId) {
    if (memberId == null) {
        throw new MemberNotFoundException("회원가입이 필요합니다.");
    }
    return memberService.getById(memberId);
}
```

**방식 B: Method Security로 사전 차단**

```java
@GetMapping("/me")
@PreAuthorize("principal.isRegistered()")
public ResponseEntity<?> getMe(@CurrentMemberId Long memberId) {
    // memberId는 null이 아님을 보장
    return memberService.getById(memberId);
}
```

#### 8.2 여러 필드가 필요한 경우

대부분의 경우 `@CurrentMemberId`만으로 충분하지만, 드물게 여러 필드가 필요한 경우 `MemberPrincipal` 전체를 주입받습니다:

```java
@GetMapping("/profile")
public ResponseEntity<?> buildProfile(
    @AuthenticationPrincipal MemberPrincipal principal) {

    if (!principal.isRegistered()) {
        return ResponseEntity.status(403).body("회원가입 필요");
    }

    return ResponseEntity.ok(ProfileResponse.builder()
        .memberId(principal.memberId())
        .email(principal.email())
        .nickname(principal.nickname())
        .role(principal.role())
        .build());
}
```

---

## 마무리

Spring Security는 강력한 보안 프레임워크이지만, 그대로 사용하면 코드가 장황해지고 의도가 불명확해질 수 있습니다. 이번 경험을 통해 다음과 같은 교훈을 얻었습니다:

1. **프레임워크를 우회하지 말고 확장하라**
   - `@AuthenticationPrincipal` SpEL 기능을 활용하면 Spring Security 생태계와 자연스럽게 통합됩니다.

2. **도메인 언어로 표현하라**
   - `@CurrentMemberId`, `@CurrentAuthSub`는 비즈니스 의도를 명확히 드러냅니다.

3. **타입 안전성을 확보하라**
   - Record 기반 `MemberPrincipal`로 불변성과 스레드 안전성을 동시에 확보했습니다.

4. **단계적 정보 수집 패턴을 활용하라**
   - Progressive Profiling으로 사용자 경험을 개선하고 데이터 일관성을 보장했습니다.

Spring Security의 SpEL 기능은 자주 간과되지만, 매우 강력합니다. `@AuthenticationPrincipal(expression = "...")`을 활용하면 커스텀 ArgumentResolver 없이도 깔끔한 인증 정보 주입이 가능합니다.

---

## 참고 자료

### 공식 문서
- [Spring Security - @AuthenticationPrincipal](https://docs.spring.io/spring-security/reference/servlet/integrations/mvc.html#mvc-authentication-principal)
- [Spring Expression Language (SpEL)](https://docs.spring.io/spring-framework/reference/core/expressions.html)
- [Spring Security - Testing](https://docs.spring.io/spring-security/reference/servlet/test/index.html)

### 관련 패턴
- Progressive Profiling: https://www.nngroup.com/articles/progressive-disclosure/
- Auth0 Integration Guide: https://auth0.com/docs/quickstart/backend/java-spring-security5

### 프로젝트 컨텍스트
- Giftify Backend - Auth0 Integration (internal)
- Member BC Architecture Guide (internal)
