---
title: "ReactJS와 NodeJS"
summary: "React는 UI 라이브러리이고, Node.js는 JavaScript 런타임이다. 둘 다 JavaScript를 사용하지만 역할이 완전히 다르다. 이 글에서는 React와 Node.js의 본질, 이 둘이 함께 사용되는 이유, 그리고 각각의 내부 동작을 살펴본다."
publishedAt: 2026-03-07
category: frontend
tags: ["frontend"]
status: draft
source: "vault:01-Projects/blog/drafts/ReactJS와 NodeJS.md"
---
## TL;DR

React는 UI 라이브러리이고, Node.js는 JavaScript 런타임이다. 둘 다 JavaScript를 사용하지만 역할이 완전히 다르다. 이 글에서는 React와 Node.js의 본질, 이 둘이 함께 사용되는 이유, 그리고 각각의 내부 동작을 살펴본다.

---

## 1. React란?

### 1.1 핵심 개념

- [TODO: UI = f(state) -- 상태의 함수로서의 UI]
- [TODO: Virtual DOM과 Reconciliation]
- [TODO: 컴포넌트 기반 아키텍처]

```jsx
// [TODO: React 컴포넌트 예시]
function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(c => c + 1)}>{count}</button>;
}
```

### 1.2 React의 렌더링 과정

```
State 변경 -> Virtual DOM 생성 -> Diff 계산 -> 실제 DOM 최소 업데이트
```

- [TODO: Fiber 아키텍처의 역할]
- [TODO: Concurrent Mode와 우선순위 기반 렌더링]

---

## 2. Node.js란?

### 2.1 핵심 개념

- [TODO: V8 엔진 + libuv = 서버 사이드 JavaScript]
- [TODO: 싱글 스레드 이벤트 루프 모델]
- [TODO: npm 생태계]

### 2.2 Node.js 이벤트 루프

```
   +-------------------------------------------+
   |           Node.js Event Loop               |
   |                                           |
   |  timers -> pending -> idle -> poll ->     |
   |  check -> close callbacks                 |
   |                                           |
   +-------------------------------------------+
```

- [TODO: 각 phase 설명]
- [TODO: libuv의 스레드 풀 (파일 I/O, DNS)]

---

## 3. 왜 React + Node.js인가?

### 3.1 풀스택 JavaScript

- [TODO: 프론트엔드/백엔드 언어 통일의 장점]
- [TODO: 타입 공유 (TypeScript), 코드 공유 (isomorphic)]

### 3.2 SSR (Server-Side Rendering)

```
// [TODO: Next.js의 SSR 흐름]
// 1. Node.js에서 React 컴포넌트를 HTML로 렌더링
// 2. 클라이언트에서 Hydration
```

- [TODO: SSR이 필요한 이유 (SEO, 초기 로딩)]
- [TODO: RSC (React Server Components)의 등장]

---

## 4. Node.js vs Spring (Java 백엔드 관점)

| | Node.js | Spring Boot |
|---|---------|-------------|
| I/O 모델 | [TODO: 비동기 논블로킹] | [TODO: 스레드 풀 + Blocking] |
| 동시성 | [TODO: 이벤트 루프] | [TODO: 스레드 per 요청] |
| CPU 집약 작업 | [TODO: 약함] | [TODO: 강함] |
| 생태계 | [TODO: npm] | [TODO: Maven/Gradle] |
| 적합한 유형 | [TODO: I/O 바운드, 실시간] | [TODO: 비즈니스 로직, 트랜잭션] |

- [TODO: 인프런이 Node.js를 선택한 이유 추정]
- [TODO: 대규모 서비스에서 두 기술을 혼용하는 사례]

---

## 5. 실무에서의 선택 기준

- [TODO: 팀의 기술 스택과 채용 시장]
- [TODO: I/O bound vs CPU bound 워크로드]
- [TODO: "올바른 도구를 올바른 곳에"]

---

## References

- [TODO: React 공식 문서 - react.dev]
- [TODO: Node.js 공식 문서 - nodejs.org]
- [TODO: Next.js 공식 문서 - nextjs.org]
