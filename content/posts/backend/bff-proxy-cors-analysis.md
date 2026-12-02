---
title: "CORS 설정 없이 API 호출하기: Next.js BFF 프록시 패턴 분석"
summary: "Giftify 프론트엔드(Next.js)가 백엔드(Spring Boot)를 호출할 때, 백엔드에 CORS 설정이 전혀 없는데도 정상 동작한다. 이 글은 그 비밀을 풀어내는 여정이다. 핵심은 단 한 줄의 코드에 있다:"
publishedAt: 2026-02-27
category: backend
tags: ["cors", "nextjs", "bff", "proxy", "security", "frontend", "backend", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-37-bff-proxy-cors-analysis.md"
---
## 개요

Giftify 프론트엔드(Next.js)가 백엔드(Spring Boot)를 호출할 때, 백엔드에 **CORS 설정이 전혀 없는데도** 정상 동작한다. 이 글은 그 비밀을 풀어내는 여정이다. 핵심은 단 한 줄의 코드에 있다:

```typescript
const BASE_URL = typeof window === 'undefined' ? API_URL : '/api/proxy';
```

이 한 줄이 어떻게 CORS 문제를 회피하고, 동시에 보안을 강화하는지 알아보자.

## CORS가 발생하는 이유

### Same-Origin Policy

브라우저는 보안을 위해 Same-Origin Policy를 강제한다. Origin은 프로토콜 + 호스트 + 포트의 조합:

```
http://localhost:3000  ← Next.js 프론트엔드
http://localhost:8080  ← Spring Boot 백엔드

프로토콜: 동일 (http)
호스트:   동일 (localhost)
포트:     다름 (3000 vs 8080)
→ Cross-Origin!
```

브라우저에서 직접 `http://localhost:8080/api/v2/orders`를 호출하면:

```
브라우저 → OPTIONS http://localhost:8080/api/v2/orders  (Preflight)
           Origin: http://localhost:3000
           Access-Control-Request-Method: POST

백엔드 → Access-Control-Allow-Origin 헤더 없음
         → 브라우저가 실제 요청 차단!
```

### Giftify 백엔드에는 CORS 설정이 없다

```java
// ❌ CORS 설정 없음!
@RestController
@RequestMapping("/api/v2/orders")
public class OrderController {
    @PostMapping
    public ResponseEntity<OrderResponse> createOrder(...) {
        // ...
    }
}

// ❌ SecurityConfig에도 없음
@Bean
SecurityFilterChain filterChain(HttpSecurity http) {
    return http
        // .cors()  ← 설정 없음
        .authorizeHttpRequests(...)
        .build();
}
```

그런데 프론트엔드는 정상 동작한다. 어떻게?

## 해답: BFF 프록시 패턴

### 핵심 한 줄

```typescript
// src/lib/api/client.ts
const BASE_URL = typeof window === 'undefined' ? API_URL : '/api/proxy';

export const apiClient = {
  async post<T>(path: string, body: any): Promise<T> {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return response.json();
  },
};
```

**분기 로직:**
- `typeof window === 'undefined'` (Node.js 환경)
  - → BASE_URL = "http://localhost:8080" (백엔드 직접)
- `typeof window !== 'undefined'` (브라우저 환경)
  - → BASE_URL = "/api/proxy" (Same-Origin 프록시)

### 브라우저 요청 흐름

```
┌─────────────────────────────────────────────────────────────────┐
│  1. 클라이언트 컴포넌트 (브라우저)                               │
└─────────────────────────────────────────────────────────────────┘
브라우저 (localhost:3000)
  |
  | fetch("/api/proxy/api/v2/orders", { method: "POST", body: {...} })
  |
  | ← Same-Origin 요청 (localhost:3000 → localhost:3000)
  | ← CORS 발생하지 않음!
  |
  v
Next.js 서버 (localhost:3000)
  |
  | src/app/api/proxy/[...path]/route.ts
  | proxyRequest() 함수 실행
  |
  | 1. Auth0 세션에서 액세스 토큰 획득
  |    const tokenResult = await auth0.getAccessToken();
  |
  | 2. 백엔드 URL 조립
  |    url = "http://localhost:8080/api/v2/orders"
  |
  | 3. 서버-to-서버 fetch (브라우저 아님 → CORS 무관!)
  |    fetch(url, {
  |      method: "POST",
  |      headers: { Authorization: "Bearer " + accessToken },
  |      body: body,
  |    })
  |
  v
Spring Boot 백엔드 (localhost:8080)
  |
  | 일반 HTTP 요청으로 처리
  | CORS 검사 없음 (서버 간 통신)
  |
  v
응답 → Next.js → NextResponse.json(json, { status }) → 브라우저
```

### 서버 컴포넌트 요청 흐름

```
┌─────────────────────────────────────────────────────────────────┐
│  2. 서버 컴포넌트 (Next.js 서버)                                 │
└─────────────────────────────────────────────────────────────────┘
Next.js 서버 (localhost:3000)
  |
  | createAuthenticatedClient()
  |   → auth0.getSession() → accessToken 획득
  |   → apiClient.get("/api/v2/fundings")
  |
  | BASE_URL = "http://localhost:8080" (typeof window === 'undefined')
  |
  | fetch("http://localhost:8080/api/v2/fundings", {
  |   headers: { Authorization: "Bearer ..." }
  | })
  |
  | ← 서버-to-서버 직접 통신
  | ← 프록시 경유하지 않음 (불필요한 홉 제거)
  |
  v
Spring Boot 백엔드 (localhost:8080)
```

## CORS가 발생하지 않는 이유

**CORS는 브라우저가 강제하는 정책**이다. 서버 간 통신에서는 CORS가 존재하지 않는다.

```
경로 A (클라이언트 컴포넌트):
  브라우저 → Next.js    : Same-Origin (localhost:3000 → localhost:3000) → CORS 없음 ✅
  Next.js → 백엔드      : 서버 간 통신 → CORS 없음 ✅

경로 B (서버 컴포넌트):
  Next.js → 백엔드      : 서버 간 통신 → CORS 없음 ✅
```

어느 경로든 **Cross-Origin 브라우저 요청이 발생하지 않는다**. 따라서 백엔드에 CORS 설정이 전혀 없어도 동작한다.

## 프록시 라우트 상세 분석

### Catch-All Dynamic Route

```typescript
// src/app/api/proxy/[...path]/route.ts

export async function GET(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxyRequest(req, params.path, 'GET');
}

export async function POST(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxyRequest(req, params.path, 'POST');
}

export async function PUT(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxyRequest(req, params.path, 'PUT');
}

export async function DELETE(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxyRequest(req, params.path, 'DELETE');
}
```

**URL 매핑:**
```
/api/proxy/api/v2/orders       → path = ["api", "v2", "orders"]
/api/proxy/api/v2/fundings/123 → path = ["api", "v2", "fundings", "123"]

pathString = path.join("/")    → "api/v2/orders"
url = API_URL + "/" + pathString → "http://localhost:8080/api/v2/orders"
```

### 토큰 주입 (핵심 보안 기능)

```typescript
async function proxyRequest(req: NextRequest, path: string[], method: string) {
  // 1. 세션에서 액세스 토큰 획득
  const tokenResult = await auth0.getAccessToken();

  // 2. Authorization 헤더 주입
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${tokenResult.accessToken}`,
  };

  // 3. Idempotency-Key 전달 (있으면)
  const idempotencyKey = req.headers.get('Idempotency-Key');
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }

  // 4. 백엔드로 요청
  const url = `${process.env.NEXT_PUBLIC_API_URL}/${path.join('/')}`;
  const body = await req.text();
  const response = await fetch(url, { method, headers, body });

  // 5. 응답 반환
  const json = await response.json();
  return NextResponse.json(json, { status: response.status });
}
```

**핵심:** 브라우저는 액세스 토큰을 직접 알지 못한다!

```
브라우저 → (세션 쿠키만 포함) → Next.js 프록시
Next.js  → (Bearer 토큰 주입) → 백엔드

브라우저의 JavaScript에서 액세스 토큰에 접근할 수 없으므로
XSS 공격으로 토큰이 탈취될 위험이 없다.
```

## BFF 프록시 패턴의 장단점

### 장점

#### 1. CORS 설정 불필요

백엔드에 `Access-Control-Allow-Origin` 등을 설정할 필요 없음:

```java
// ❌ 필요 없음!
@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration config = new CorsConfiguration();
    config.setAllowedOrigins(List.of(
        "http://localhost:3000",
        "https://giftify.example.com"
    ));
    // ...
}
```

환경별로 허용 Origin을 관리하는 번거로움 제거.

#### 2. 토큰 은닉 (보안)

- 액세스 토큰이 브라우저 JavaScript에 노출되지 않음
- HttpOnly 세션 쿠키만 브라우저에 존재
- 실제 Bearer 토큰은 서버 세션에만 저장
- → **XSS로 토큰 탈취 불가**

#### 3. 단일 Origin

브라우저 입장에서 모든 API 호출이 `localhost:3000`으로 향함:
- Mixed Content 경고 없음
- CSP(Content Security Policy) 설정 단순화
- 쿠키 전송 정책 단순화

#### 4. 백엔드 URL 은닉

- 브라우저 DevTools의 Network 탭에 백엔드 URL 노출 안 됨
- 프록시 뒤에 숨겨져 백엔드 주소를 알기 어려움

#### 5. 중앙 집중식 헤더 관리

```typescript
// Idempotency-Key, Authorization 등을 프록시에서 일괄 처리
const headers = {
  'Authorization': `Bearer ${accessToken}`,
  'Idempotency-Key': req.headers.get('Idempotency-Key'),
  'X-Request-ID': generateRequestId(),
};
```

클라이언트 코드에서 토큰 관리 로직 불필요.

### 단점

#### 1. 추가 네트워크 홉

```
브라우저 → Next.js → 백엔드 (2홉)
직접 호출: 브라우저 → 백엔드 (1홉)

추가 레이턴시: ~1-5ms (대부분 무시 가능)
```

#### 2. Next.js 서버 부하

- 모든 API 요청이 Next.js 서버를 경유
- 트래픽이 많으면 병목 가능
- 해결: Next.js 인스턴스 수평 확장

#### 3. 디버깅 복잡도

- 브라우저 Network 탭: `/api/proxy/*` 요청만 보임
- 실제 백엔드로 간 요청은 Next.js 서버 로그 확인 필요
- 보완: `console.log("[Proxy] Forwarding to ...")` 로그 추가

#### 4. WebSocket/SSE 미지원

- 현재 프록시는 HTTP 요청/응답만 처리
- 실시간 통신 필요 시 별도 처리 필요 (Next.js API Route에서 WebSocket 프록시)

#### 5. 파일 업로드 제한

```typescript
const body = await req.text();  // 메모리에 전체 로드
```

대용량 파일 업로드 시 메모리 문제 가능. 스트리밍 처리 필요.

## 대안 비교

### 백엔드 CORS 설정 방식

```java
@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration config = new CorsConfiguration();
    config.setAllowedOrigins(List.of(
        "http://localhost:3000",          // 로컬
        "https://dev.giftify.com",        // dev
        "https://giftify.example.com"     // prod
    ));
    config.setAllowedMethods(List.of("GET","POST","PUT","PATCH","DELETE"));
    config.setAllowedHeaders(List.of("*"));
    config.setAllowCredentials(true);
    return new UrlBasedCorsConfigurationSource(Map.of("/**", config));
}
```

**관리 포인트:**
- 환경별 Origin 목록 수동 관리
- 새 프론트엔드 도메인 추가 시 백엔드 배포 필요
- `AllowCredentials=true` + 와일드카드(`*`) 동시 사용 불가
- Preflight 캐시(`Access-Control-Max-Age`) 설정 필요

### Nginx 리버스 프록시

```nginx
server {
    listen 80;

    location /api {
        proxy_pass http://backend:8080;
        proxy_set_header Authorization $http_authorization;
    }
}
```

**장점:**
- 고성능 (Nginx는 C로 작성)
- 캐싱, rate limiting 등 기능 풍부

**단점:**
- 추가 인프라 관리 필요
- 토큰 은닉 불가 (브라우저가 직접 토큰 전송)

### API Gateway

```
브라우저 → API Gateway → 백엔드
```

**장점:**
- 인증, rate limiting, 변환 등 중앙 집중
- 여러 백엔드 통합

**단점:**
- 복잡도 증가 (Kong, AWS API Gateway 등)
- 추가 비용

### 방법별 비교표

```
+-----------------------------------------------------------------------+
| 방법              | CORS 설정 | 토큰 노출 | 추가 홉 | 복잡도          |
|-------------------|-----------|-----------|---------|-----------------|
| BFF 프록시 (현재) | 불필요     | 안 됨 ✅   | +1홉    | 프록시 라우트    |
| 백엔드 CORS 설정  | 필요       | 됨 ⚠      | 없음    | Origin 관리     |
| Nginx 리버스 프록시| 불필요     | 됨 ⚠      | +1홉    | Nginx 설정      |
| API Gateway       | 불필요     | 설정따라  | +1홉    | 게이트웨이 운영  |
+-----------------------------------------------------------------------+
```

## 프로덕션 환경에서의 동작

### 로컬

```
브라우저 (3000) → Next.js (3000) → 백엔드 (8080)
모두 localhost
```

### k3d (dev)

```
브라우저
  ↓ HTTPS
Ingress (Traefik)
  ↓
Next.js Pod (3000)
  ↓ http://api-server:8080 (k8s Service DNS)
백엔드 Pod (8080)
```

### 프로덕션

```
브라우저
  ↓ HTTPS
Cloudflare CDN
  ↓
Next.js 서버
  ↓ http://api-server (내부 DNS)
백엔드 서버
```

**핵심:** 어느 환경이든 구조는 동일
- 브라우저 → Next.js: Same-Origin (프록시 경유)
- Next.js → 백엔드: 서버 간 통신 (CORS 무관)
- `NEXT_PUBLIC_API_URL`만 환경별로 변경

## 실전 팁

### 1. 환경 변수 관리

```bash
# .env.local (로컬)
NEXT_PUBLIC_API_URL=http://localhost:8080

# .env.development (k3d)
NEXT_PUBLIC_API_URL=http://api-server:8080

# .env.production (프로덕션)
NEXT_PUBLIC_API_URL=http://api-server.production.svc.cluster.local
```

### 2. 에러 응답 투명 전달

```typescript
const response = await fetch(url, { method, headers, body });
const json = await response.json();

// 백엔드의 상태 코드를 그대로 클라이언트에 전달
return NextResponse.json(json, { status: response.status });
```

**효과:**
- 백엔드 400 → 브라우저 400
- 백엔드 500 → 브라우저 500
- React Query 등 클라이언트 라이브러리의 에러 핸들링 정상 동작

### 3. Idempotency-Key 전달

```typescript
// 클라이언트
fetch('/api/proxy/api/v2/orders', {
  method: 'POST',
  headers: {
    'Idempotency-Key': generateUUID(),
  },
  body: JSON.stringify(order),
});

// 프록시
const idempotencyKey = req.headers.get('Idempotency-Key');
if (idempotencyKey) {
  headers['Idempotency-Key'] = idempotencyKey;
}
```

중복 주문 방지를 위한 멱등성 키를 백엔드까지 투명하게 전달.

### 4. POST → GET 리다이렉트 방지

```typescript
const response = await fetch(url, {
  method,
  headers,
  body,
  redirect: 'manual',  // 리다이렉트를 따라가지 않고 302 그대로 반환
});
```

백엔드가 302를 반환하면 fetch는 기본적으로 리다이렉트를 따라가며 POST → GET으로 변환. `redirect: 'manual'`로 방지.

### 5. 로깅

```typescript
console.log(`[Proxy] ${method} ${url}`);
console.log(`[Proxy] Response: ${response.status}`);
```

디버깅 시 Next.js 서버 로그에서 실제 백엔드 요청 추적 가능.

## 결론

Giftify 프론트엔드가 백엔드 CORS 설정 없이 동작하는 이유:

1. **`typeof window` 분기**: 브라우저/서버 환경 자동 감지
2. **Same-Origin 프록시**: 브라우저 → Next.js (CORS 발생 안 함)
3. **서버 간 통신**: Next.js → 백엔드 (CORS 적용 안 됨)
4. **토큰 은닉**: 브라우저에 액세스 토큰 노출 안 함 (XSS 방어)

이 패턴은 **BFF(Backend for Frontend) 프록시 패턴**으로, CORS 회피가 주 목적이 아니라:
- **토큰 관리 중앙화**
- **API 계층 추상화**
- **보안 강화** (토큰 은닉)

가 본래 목적이다. CORS 불필요는 이 구조의 부수적 이점이다.

**트레이드오프:**
- 추가 홉 (~1-5ms) vs 보안 강화 + CORS 관리 제거
- 대부분의 경우 보안과 편의성이 우선

선물 펀딩 플랫폼 Giftify에서는 BFF 프록시 패턴 덕분에:
- 백엔드 CORS 설정 0줄
- XSS 토큰 탈취 위험 0%
- 환경별 Origin 관리 불필요

프론트엔드-백엔드 협업 시 고려해볼 만한 패턴이다.

---

*이 글은 실제 프로젝트에서 "왜 CORS 설정이 없는데 동작하지?"라는 질문에서 시작되어, Next.js와 Spring Boot 간의 통신 메커니즘을 깊이 탐구한 결과를 담았습니다.*
