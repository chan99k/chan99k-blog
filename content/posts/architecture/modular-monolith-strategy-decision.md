---
title: "모듈러 모놀리스 vs MSA: 우리 팀이 하이브리드 전략을 선택한 이유"
summary: "Giftify 프로젝트의 아키텍처를 결정하면서, 모놀리스와 마이크로서비스의 이분법을 넘어 \"물리적 계층 구조를 갖추고 내부적으로 패키지 격리와 이벤트 기반 통신을 지향하는 모듈러 모놀리스\"를 채택했다. 이 결정 기록의 핵심 논의와 결정 과정을 정리한다."
publishedAt: 2026-02-27
category: architecture
tags: ["modular-monolith", "microservices", "architecture-decision", "msa", "spring-modulith"]
status: preview
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-22-modular-monolith-strategy-decision.md"
---
# 모듈러 모놀리스 vs MSA: 하이브리드 전략을 선택한 이유

## 요약

Giftify 프로젝트의 아키텍처를 결정하면서, 모놀리스와 마이크로서비스의 이분법을 넘어 "물리적 계층 구조를 갖추고 내부적으로 패키지 격리와 이벤트 기반 통신을 지향하는 모듈러 모놀리스"를 채택했다. 이 결정의 핵심 논의와 과정을 정리한다.

## 의사결정 배경

### 팀 상황

- 3-4인의 소규모 팀
- 프로젝트 초기 단계 (MVP)
- 도메인 경계가 아직 불명확
- DevOps 인프라 경험 부족

### 고려한 대안

| 대안 | 장점 | 단점 |
|------|------|------|
| 전통적 모놀리스 | 단순, 빠른 개발 | 도메인 결합, 확장 한계 |
| 마이크로서비스 | 독립 배포, 확장성 | 운영 복잡도, 분산 트랜잭션 |
| **모듈러 모놀리스** | **명확한 경계 + 단일 배포** | 규율 필요, 런타임 격리 부재 |

## 핵심 결정 5가지

### 1. 최상위 구조: bc / support / bootstrap

프로젝트 루트를 비즈니스(bc), 기술 지원(support), 실행(bootstrap) 3축으로 분리했다.

### 2. 모듈 공유 전략

`bc/shared`(비즈니스 공유)와 `support/*`(기술 공유)를 물리적으로 분리하여, 공통 모듈이 "거대 진흙 덩어리"가 되는 것을 방지했다.

### 3. 도메인 간 통신

- **조회(Query)**: 동기, Java Interface(Port) 호출
- **명령/전파**: 비동기, Spring ApplicationEvent

### 4. 의존성 관리

`implementation`을 기본으로 하여 모듈 간 캡슐화를 유지하고, Version Catalog(`libs.versions.toml`)로 버전을 중앙 관리한다.

### 5. MSA 전환 대비

각 `bc/*` 디렉토리가 이미 물리적으로 분리되어 있어, 필요 시 독립된 Spring Boot 애플리케이션으로 추출 가능하다. Strangler Fig Pattern으로 점진적 전환이 가능하다.

## 결정 이후 1개월

모듈러 모놀리스를 운영하면서 확인한 장점:

1. **빠른 개발 속도**: 단일 JVM에서 디버깅, 단일 DB에서 트랜잭션
2. **명확한 경계**: Gradle 모듈 단위로 의존성 관리, 컴파일 타임에 위반 감지
3. **이벤트 기반 소통**: Spring Modulith 아웃박스 패턴으로 at-least-once 보장
4. **K8s 배포 단순**: 단일 Pod, 단일 이미지

결정 시점(2026-02-27) 기준으로 코드에서 확인한 수치는 다음과 같다. 괄호는 2026-11-03 시점의 값이다.

- Gradle 모듈 12개: bc 6개(shared 포함), support 5개, bootstrap 1개 (현재도 12개)
- Gradle 의존 선언 중 `implementation` 110개, `api` 2개 (현재 122개, 2개)
- Spring Modulith 이벤트 리스너(`@ApplicationModuleListener`) 44곳 (현재 51곳)
- 이름이 `Port`로 끝나는 interface 12개 (현재 14개)

## 교훈

1. **아키텍처는 팀 역량에 맞추어야 한다**: MSA의 운영 복잡도를 감당할 수 없는 팀이 MSA를 선택하면 오히려 생산성이 하락한다.
2. **모듈러 모놀리스는 "타협"이 아니다**: 명확한 경계와 규율이 있다면, MSA의 많은 이점을 단일 배포 단위 안에서 얻을 수 있다.
3. **결정은 되돌릴 수 있어야 한다**: 모듈러 모놀리스 → MSA 전환이 가능한 구조를 처음부터 설계한 것이 핵심이다.

## 참고자료

- [Modular Monolith with DDD](https://github.com/kgrzybek/modular-monolith-with-ddd) - Kamil Grzybek
- [Spring Modulith Reference](https://docs.spring.io/spring-modulith/reference/)
- [ADR (Architecture Decision Records)](https://adr.github.io/)
- Giftify 코드베이스: `settings.gradle.kts`, `bc/`, `support/`, `bootstrap/`
