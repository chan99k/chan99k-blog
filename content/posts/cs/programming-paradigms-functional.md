---
title: "패러다임이 지배하는 소프트웨어 세상 (w. 함수형 패러다임)"
summary: "프로그래밍 패러다임은 \"무엇을 금지하는가\"로 정의된다. 구조적 프로그래밍은 goto를, 객체지향은 함수 포인터의 직접 사용을, 함수형은 할당문을 금지한다. 이 글에서는 함수형 패러다임이 왜 현대 소프트웨어에서 점점 중요해지는지 탐구한다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/패러다임이 지배하는 소프트웨어 세상 (w. 함수형 패러다임).md"
---
## TL;DR

프로그래밍 패러다임은 "무엇을 금지하는가"로 정의된다. 구조적 프로그래밍은 goto를, 객체지향은 함수 포인터의 직접 사용을, 함수형은 할당문을 금지한다. 이 글에서는 함수형 패러다임이 왜 현대 소프트웨어에서 점점 중요해지는지 탐구한다.

---

## 1. 패러다임이란 무엇인가

- [TODO: Robert C. Martin의 "Clean Architecture" 중 패러다임 정의 인용]
- 3대 패러다임: 구조적, 객체지향, 함수형
- 각 패러다임이 "제거한 것":
  - 구조적: `goto` (무분별한 제어 흐름 이동)
  - 객체지향: 함수 포인터의 직접 사용 (다형성으로 대체)
  - 함수형: 가변 상태의 할당 (불변성으로 대체)

---

## 2. 함수형 프로그래밍 패러다임이란?

### 2.1 핵심 개념

- **순수 함수 (Pure Function)**: 같은 입력 -> 항상 같은 출력, 부수 효과 없음
- **불변성 (Immutability)**: 데이터는 생성 후 변경되지 않음
- **일급 함수 (First-class Function)**: 함수를 값처럼 전달, 반환, 저장
- **고차 함수 (Higher-order Function)**: 함수를 인자로 받거나 반환하는 함수

```
// [TODO: 명령형 vs 함수형 코드 비교 예제]
// 예: 리스트에서 짝수만 필터링하여 제곱한 합 구하기
```

### 2.2 왜 불변성이 중요한가

- [TODO: 멀티스레드 환경에서 가변 상태가 일으키는 문제]
- [TODO: 동시성 버그 사례 -- race condition, deadlock]
- 불변 객체는 공유해도 안전하다

---

## 3. 현대 언어에서의 함수형 요소

| 언어 | 함수형 요소 | 예시 |
|------|-------------|------|
| Java 8+ | Stream API, Optional, Lambda | [TODO: 코드 예시] |
| Kotlin | data class, let/run/apply, Sequence | [TODO: 코드 예시] |
| JavaScript | Array.map/filter/reduce, arrow fn | [TODO: 코드 예시] |
| Python | list comprehension, functools | [TODO: 코드 예시] |

- [TODO: 왜 순수 함수형 언어(Haskell, Erlang)가 아닌 멀티패러다임이 주류인지]

---

## 4. 함수형이 실무에서 빛나는 순간

### 4.1 데이터 파이프라인

```
// [TODO: Stream API로 복잡한 데이터 변환 파이프라인 예시]
// raw data -> filter -> map -> groupBy -> aggregate
```

### 4.2 이벤트 처리

- [TODO: Reactor/RxJava에서 함수형 합성이 필수인 이유]
- [TODO: Spring Modulith 이벤트 핸들러와 함수형 스타일]

### 4.3 테스트 용이성

- [TODO: 순수 함수는 입출력만 검증하면 되는 이유]
- [TODO: Mock 없이 테스트 가능한 코드 예시]

---

## 5. 함수형의 한계와 균형

- [TODO: 모든 것을 불변으로 만들 때의 성능 오버헤드]
- [TODO: 상태가 필수인 영역 (DB, I/O, UI)]
- [TODO: 실용주의적 접근 -- "핵심 로직은 함수형, I/O 경계는 명령형"]

---

## 정리

- [TODO: 패러다임은 도구가 아니라 사고방식]
- [TODO: 한 패러다임에 갇히지 않기 -- 멀티패러다임의 지혜]

---

## References

- [TODO: Clean Architecture - Robert C. Martin, Chapter 3-6]
- [TODO: Functional Programming in Java - Venkat Subramaniam]
- [TODO: Why Functional Programming Matters - John Hughes]
