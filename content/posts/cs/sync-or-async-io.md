---
title: "Sync or Async I/O"
summary: "동기 I/O는 결과를 기다리는 동안 스레드를 점유한다. 비동기 I/O는 요청만 보내고 스레드를 반환한 뒤, 완료 시 알림을 받는다. 이 차이가 10K 문제를 해결하고, Node.js와 Netty가 존재하는 이유다."
publishedAt: 2026-03-30
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/Sync or Async IO.md"
---
## TL;DR

동기 I/O는 결과를 기다리는 동안 스레드를 점유한다. 비동기 I/O는 요청만 보내고 스레드를 반환한 뒤, 완료 시 알림을 받는다. 이 차이가 10K 문제를 해결하고, Node.js와 Netty가 존재하는 이유다.

---

## 1. I/O란 무엇인가

- [TODO: 디스크 I/O, 네트워크 I/O, 파일 시스템 I/O]
- [TODO: I/O가 CPU 연산보다 수만 배 느린 이유 (나노초 vs 밀리초)]

```
CPU Register:  ~1ns
L1 Cache:      ~1ns
RAM:           ~100ns
SSD:           ~100us (100,000ns)
Network:       ~1ms   (1,000,000ns)
```

---

## 2. Blocking vs Non-blocking

### 2.1 Blocking I/O

```
// [TODO: 의사 코드]
data = read(socket);   // 데이터가 올 때까지 스레드 정지
process(data);
```

- [TODO: 1 요청 = 1 스레드 모델의 한계]
- [TODO: C10K 문제 -- 10,000 동시 연결이 왜 어려운가]

### 2.2 Non-blocking I/O

```
// [TODO: 의사 코드]
result = read(socket);  // 즉시 반환 (데이터 없으면 EAGAIN)
if (result == EAGAIN) {
    // 나중에 다시 시도
}
```

- [TODO: polling의 비효율성]

---

## 3. I/O 멀티플렉싱

### 3.1 select / poll / epoll / kqueue

| | select | poll | epoll | kqueue |
|---|--------|------|-------|--------|
| OS | [TODO] | [TODO] | [TODO] | [TODO] |
| 시간복잡도 | [TODO] | [TODO] | [TODO] | [TODO] |
| FD 제한 | [TODO] | [TODO] | [TODO] | [TODO] |

- [TODO: epoll의 이벤트 기반 방식이 왜 효율적인지]
- [TODO: Node.js의 libuv가 epoll/kqueue를 추상화하는 방법]

---

## 4. 비동기 I/O 모델 비교

### 4.1 Reactor 패턴

```
// [TODO: 이벤트 루프 + 이벤트 핸들러 다이어그램]
// Node.js, Netty, Nginx가 사용하는 패턴
```

### 4.2 Proactor 패턴

```
// [TODO: OS가 I/O를 완료한 후 통지하는 방식]
// Windows IOCP, io_uring (Linux 5.1+)
```

### 4.3 코루틴/가상 스레드 방식

- [TODO: Kotlin Coroutine의 suspend 함수]
- [TODO: Java 21+ Virtual Thread -- 동기 코드처럼 쓰되 비동기로 동작]

---

## 5. 언어/프레임워크별 구현

| 기술 | I/O 모델 | 이벤트 루프 | 특징 |
|------|---------|-------------|------|
| Node.js | [TODO] | libuv | [TODO] |
| Netty | [TODO] | EventLoopGroup | [TODO] |
| Spring WebFlux | [TODO] | Reactor Netty | [TODO] |
| Go | [TODO] | goroutine + netpoller | [TODO] |
| Java 21+ | [TODO] | Virtual Thread | [TODO] |

---

## 6. 실무 시사점

- [TODO: 언제 동기 I/O가 충분한가 (요청량이 적을 때)]
- [TODO: 비동기의 복잡성 비용 -- 디버깅, 스택 트레이스, 트랜잭션 관리]
- [TODO: "비동기는 성능이 아니라 확장성의 도구"]

---

## References

- [TODO: Unix Network Programming - W. Richard Stevens]
- [TODO: Node.js Design Patterns - Mario Casciaro]
- [TODO: io_uring - Efficient I/O for Linux]
