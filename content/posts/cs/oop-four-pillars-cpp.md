---
title: "캡상추다형성은 무엇일까 (w. C++)"
summary: "\"캡상추다\" -- 캡슐화, 상속, 추상화, 다형성. OOP의 4대 특성이라 불리지만, 이것이 정말 OOP의 본질인가? C++ 코드를 통해 각 개념을 살펴보고, Robert C. Martin이 말하는 OOP의 진짜 의미를 탐구한다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/캡상추다형성은 무엇일까 (w. C++).md"
---
## TL;DR

"캡상추다" -- 캡슐화, 상속, 추상화, 다형성. OOP의 4대 특성이라 불리지만, 이것이 정말 OOP의 본질인가? C++ 코드를 통해 각 개념을 살펴보고, Robert C. Martin이 말하는 OOP의 진짜 의미를 탐구한다.

---

## 1. 캡슐화 (Encapsulation)

### 1.1 정의

데이터와 데이터를 조작하는 함수를 하나로 묶고, 외부에서의 직접 접근을 제한하는 것.

```cpp
// [TODO: C++ 클래스에서 private 멤버와 public 메서드 예제]
class BankAccount {
private:
    double balance;  // 외부 직접 접근 불가
public:
    void deposit(double amount);
    double getBalance() const;
};
```

### 1.2 캡슐화 != 정보 은닉?

- [TODO: C의 .h/.c 파일 분리로 이미 캡슐화가 가능했던 이야기]
- [TODO: C++ 클래스의 private이 오히려 헤더에 구현을 노출하는 아이러니]
- [TODO: Clean Architecture의 관점 -- OOP가 캡슐화를 약화시켰다?]

---

## 2. 상속 (Inheritance)

```cpp
// [TODO: C++ 상속 예제]
class Shape {
public:
    virtual double area() const = 0;
};

class Circle : public Shape {
    double radius;
public:
    double area() const override { return 3.14159 * radius * radius; }
};
```

### 2.1 상속의 빛과 그림자

- [TODO: is-a 관계와 코드 재사용]
- [TODO: 다중 상속의 문제 (Diamond problem)]
- [TODO: "상속보다 합성을 선호하라" (GoF)]

---

## 3. 추상화 (Abstraction)

- [TODO: 추상 클래스와 인터페이스의 차이 (C++ 순수 가상 함수)]
- [TODO: 추상화 수준에 따른 계층 설계]
- [TODO: 구현 세부사항 숨기기 vs 개념 모델링의 차이]

```cpp
// [TODO: 추상 클래스와 구체 클래스 예제]
// 예: 결제 시스템에서 PaymentProcessor 추상화
```

---

## 4. 다형성 (Polymorphism)

### 4.1 C++에서의 다형성

```cpp
// [TODO: 가상 함수 테이블(vtable)을 통한 런타임 다형성]
void processShape(const Shape& s) {
    std::cout << s.area();  // 런타임에 실제 타입의 area() 호출
}
```

### 4.2 다형성의 종류

| 종류 | 메커니즘 | 예시 |
|------|---------|------|
| 서브타입(런타임) | vtable, dynamic dispatch | [TODO] |
| 매개변수(제네릭) | 템플릿 | [TODO] |
| 임시(오버로딩) | 컴파일 타임 | [TODO] |

### 4.3 다형성이 OOP의 진짜 본질인 이유

- [TODO: Robert C. Martin -- "OOP는 다형성을 통해 소스코드 의존성을 역전시킬 수 있게 해준다"]
- [TODO: 의존성 역전 원칙(DIP)과 다형성의 관계]
- [TODO: 플러그인 아키텍처가 가능한 이유]

---

## 5. C++ vs Java vs Go -- 다형성 구현 비교

| | C++ | Java | Go |
|---|-----|------|----|
| 메커니즘 | [TODO] | [TODO] | [TODO] |
| 오버헤드 | [TODO] | [TODO] | [TODO] |
| 유연성 | [TODO] | [TODO] | [TODO] |

---

## 정리

- [TODO: "캡상추다"를 암기하는 것은 의미 없다]
- [TODO: OOP의 진짜 힘은 의존성 관리에 있다]
- [TODO: 다형성 -> DIP -> 클린 아키텍처로 이어지는 흐름]

---

## References

- [TODO: Clean Architecture - Robert C. Martin, Chapter 5]
- [TODO: C++ Primer - Stanley Lippman]
- [TODO: Design Patterns - GoF]
