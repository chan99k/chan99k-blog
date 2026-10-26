---
title: "NodeJS 이벤트 루프와 Spring WebFlux 이벤트 루프"
summary: "Node.js와 Spring WebFlux는 모두 비동기 논블로킹 I/O 모델을 사용하지만, 내부 구현은 근본적으로 다르다. Node.js는 libuv 기반 싱글 스레드 이벤트 루프, WebFlux는 Netty 기반 멀티 스레드 이벤트 루프를 사용한다. 이 차이가 성능 특성과 프로그래밍 모델을 결정한다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/NodeJS 이벤트 루프와 Spring WebFlux 이벤트 루프.md"
---
## TL;DR

Node.js와 Spring WebFlux는 모두 비동기 논블로킹 I/O 모델을 사용하지만, 내부 구현은 근본적으로 다르다. Node.js는 libuv 기반 싱글 스레드 이벤트 루프, WebFlux는 Netty 기반 멀티 스레드 이벤트 루프를 사용한다. 이 차이가 성능 특성과 프로그래밍 모델을 결정한다.

---

## 1. Node.js 이벤트 루프

### 1.1 구조

```
   libuv Event Loop (싱글 스레드)
   +--------------------------------------+
   |  timers                              |
   |  pending callbacks                   |
   |  idle, prepare                       |
   |  poll        <--- I/O 이벤트 수신     |
   |  check       <--- setImmediate       |
   |  close callbacks                     |
   +--------------------------------------+
           |
   +-------+--------+
   | libuv Thread Pool (4개 기본) |
   | - 파일 I/O                  |
   | - DNS lookup                |
   | - 압축                      |
   +----------------------------+
```

- [TODO: 각 phase의 역할 상세 설명]
- [TODO: microtask queue (Promise, process.nextTick)의 우선순위]

### 1.2 핵심 특성

- **메인 스레드 1개**: CPU 집약 작업이 이벤트 루프를 블로킹
- [TODO: Worker Threads로 CPU 바운드 작업 분리]
- [TODO: Cluster 모듈로 멀티 프로세스 확장]

---

## 2. Spring WebFlux 이벤트 루프

### 2.1 구조

```
   Reactor Netty (멀티 스레드)
   +------------------------------------------+
   |  Boss EventLoopGroup (1개 스레드)          |
   |  -> 커넥션 수락                            |
   +------------------------------------------+
   |  Worker EventLoopGroup (N개 스레드)        |
   |  -> I/O 이벤트 처리, 비동기 핸들러 실행     |
   |  (기본값: CPU 코어 수)                     |
   +------------------------------------------+
```

- [TODO: Netty의 Channel Pipeline 구조]
- [TODO: EventLoop와 Channel의 1:N 매핑]

### 2.2 핵심 특성

- **EventLoop 스레드 N개**: CPU 코어를 활용한 병렬 I/O 처리
- [TODO: Reactor의 Scheduler (boundedElastic, parallel)]
- [TODO: 블로킹 코드를 boundedElastic으로 격리하는 패턴]

---

## 3. 핵심 차이 비교

| | Node.js | Spring WebFlux |
|---|---------|----------------|
| 이벤트 루프 구현 | libuv | Netty EventLoopGroup |
| 메인 스레드 수 | 1개 | CPU 코어 수 |
| I/O 멀티플렉싱 | epoll/kqueue (libuv 추상화) | epoll/kqueue (Netty 직접) |
| 프로그래밍 모델 | async/await, callback | Mono/Flux, Reactive Streams |
| CPU 바운드 대응 | Worker Threads | [TODO: parallel Scheduler] |
| 블로킹 코드 처리 | [TODO] | boundedElastic Scheduler |
| 배압 (Backpressure) | [TODO: 없음 (수동 관리)] | Reactive Streams 스펙 내장 |
| 생태계 | [TODO] | [TODO] |

---

## 4. 성능 특성

### 4.1 처리량 (Throughput)

```
// [TODO: I/O 바운드 벤치마크 비교]
// 10K 동시 연결, 100ms latency 외부 API 호출 시
// Node.js: ???
// WebFlux: ???
```

### 4.2 지연시간 (Latency)

- [TODO: Node.js -- 이벤트 루프 블로킹 시 전체 요청 지연]
- [TODO: WebFlux -- 특정 EventLoop만 영향, 나머지는 정상]

---

## 5. 인프런은 왜 Node.js를 선택했을까?

인프런의 백엔드는 Node.js(NestJS) 기반이다.

- [TODO: 프론트엔드(React) + 백엔드(Node.js) 언어 통일의 가치]
- [TODO: I/O 바운드 중심 워크로드 (강의 조회, 결제, 알림)]
- [TODO: TypeScript 풀스택의 생산성]
- [TODO: Spring WebFlux를 선택하지 않은 이유 추정 -- 학습 곡선, JVM 오버헤드]

---

## 6. Java 25 Virtual Thread와의 비교

- [TODO: Virtual Thread는 동기 코드 + 비동기 성능을 제공]
- [TODO: 이벤트 루프 모델 vs 스레드 모델의 근본 차이]
- [TODO: "비동기 프로그래밍의 복잡성 없이 동일한 확장성" -- Virtual Thread의 약속]

---

## 정리

- [TODO: Node.js -- 단순함과 생태계가 강점, CPU 바운드가 약점]
- [TODO: WebFlux -- JVM 생태계 + 배압 + 멀티코어 활용이 강점, 학습 곡선이 약점]
- [TODO: Virtual Thread -- 두 모델의 장점을 결합하려는 시도]

---

## References

- [TODO: Node.js Event Loop 공식 문서]
- [TODO: Project Reactor Reference Guide]
- [TODO: Netty in Action - Norman Maurer]
- [TODO: 인프런 기술 블로그]
