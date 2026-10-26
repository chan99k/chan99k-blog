---
title: "정신만 차리면 콜백 지옥에서도 빠져나올 수 있다"
summary: "콜백 지옥은 비동기 프로그래밍의 구조적 문제다. Promise, async/await, 그리고 Reactive Streams까지 -- 해결책은 이미 존재한다. 문제는 도구가 아니라 비동기 흐름을 이해하는 사고방식이다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/정신만 차리면 콜백 지옥에서도 빠져나올 수 있다.md"
---
## TL;DR

콜백 지옥은 비동기 프로그래밍의 구조적 문제다. Promise, async/await, 그리고 Reactive Streams까지 -- 해결책은 이미 존재한다. 문제는 도구가 아니라 비동기 흐름을 이해하는 사고방식이다.

---

## 1. Callback Hell이란?

비동기 작업을 순차적으로 처리하기 위해 콜백 안에 콜백을 중첩하는 패턴.

```javascript
// [TODO: 3-4단계 중첩된 콜백 예제]
// 파일 읽기 -> 파싱 -> DB 저장 -> 알림 발송
```

**왜 문제인가:**
- 들여쓰기가 오른쪽으로 계속 밀림 (pyramid of doom)
- 에러 처리가 각 콜백마다 중복
- 흐름 제어(분기, 반복)가 극도로 어려움
- [TODO: 실제 프로젝트에서 겪은 콜백 지옥 사례]

---

## 2. 해결책 1: Promise

```javascript
// [TODO: 위의 콜백 예제를 Promise 체이닝으로 변환]
readFile(path)
  .then(parse)
  .then(saveToDB)
  .then(notify)
  .catch(handleError);
```

**Promise의 핵심:**
- [TODO: Promise의 3가지 상태 (pending, fulfilled, rejected) 설명]
- [TODO: Promise.all, Promise.race 활용 예시]
- 한계: `.then()` 체이닝도 길어지면 가독성 저하

---

## 3. 해결책 2: async/await

```javascript
// [TODO: 동일 로직을 async/await으로 변환]
async function process() {
  const data = await readFile(path);
  const parsed = await parse(data);
  await saveToDB(parsed);
  await notify();
}
```

**async/await의 본질:**
- 비동기 코드를 동기 코드처럼 읽히게 함
- try/catch로 에러 처리 통합
- [TODO: 병렬 실행이 필요할 때 Promise.all과 함께 사용하는 패턴]

---

## 4. 해결책 3: Reactive Streams (Java/Spring 관점)

```java
// [TODO: Spring WebFlux의 Mono/Flux 예제]
// 콜백 지옥의 Java 버전인 CompletableFuture 중첩 vs Reactor 체이닝
```

- [TODO: backpressure 개념과 콜백 지옥의 관계]
- [TODO: Project Reactor의 flatMap, zip 등 조합 연산자]

---

## 5. 근본적 사고방식의 전환

콜백 지옥은 "순차적 사고"를 비동기에 강제로 적용할 때 발생한다.

- [TODO: 데이터 흐름 중심 사고 vs 제어 흐름 중심 사고 비교]
- [TODO: 이벤트 루프 모델을 이해하면 콜백이 자연스러워지는 이유]
- [TODO: Node.js, Java Virtual Thread, Kotlin Coroutine 접근법 비교]

---

## 정리

| 접근법 | 가독성 | 에러 처리 | 병렬 처리 | 학습 곡선 |
|--------|--------|-----------|-----------|-----------|
| Callback | [TODO] | [TODO] | [TODO] | [TODO] |
| Promise | [TODO] | [TODO] | [TODO] | [TODO] |
| async/await | [TODO] | [TODO] | [TODO] | [TODO] |
| Reactive | [TODO] | [TODO] | [TODO] | [TODO] |

---

## References

- [TODO: MDN - Using Promises]
- [TODO: Node.js 공식 문서 - 비동기 패턴]
- [TODO: Project Reactor 공식 문서]
