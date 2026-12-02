---
title: "Gradle 멀티 모듈 프로젝트 구조 설계: Version Catalog와 의존성 관리 실전"
summary: "모듈러 모놀리스 프로젝트를 위한 Gradle 멀티 모듈 구조 설계 경험을 공유합니다. Version Catalog로 의존성을 중앙 관리하고, settings.gradle.kts로 모듈을 체계적으로 조직하며, Root build.gradle.kts에서 공통 설정을 적용한 실전 가이드입니다."
publishedAt: 2026-02-27
category: backend
tags: ["gradle", "multi-module", "version catalog", "build system", "project structure", "architecture"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-27-gradle-multi-module-structure.md"
---
## 요약

모듈러 모놀리스 프로젝트를 위한 Gradle 멀티 모듈 구조 설계 경험을 공유합니다. Version Catalog로 의존성을 중앙 관리하고, settings.gradle.kts로 모듈을 체계적으로 조직하며, Root build.gradle.kts에서 공통 설정을 적용한 실전 가이드입니다.

---

## 본문

### 1. 모듈 분리 전략

**옵션 A: 물리적 분리 (3개 모듈)**
```
bc/payment/
├── core/         # :bc-payment-core
├── application/  # :bc-payment-application
└── adapter/      # :bc-payment-adapter
```

**옵션 B: 논리적 분리 (1개 모듈)**
```
bc/member/        # :bc-member
├── domain/
├── application/
└── adapter/
```

**선택 기준**:
- 클래스 50개 이상, 팀 3명 이상 → 옵션 A
- 그 외 → 옵션 B (Giftify 채택)

### 2. Version Catalog 활용

```toml
[versions]
springBoot = "3.2.2"

[libraries]
spring-boot-starter-web = { module = "org.springframework.boot:spring-boot-starter-web", version.ref = "springBoot" }

[bundles]
spring-boot-web = ["spring-boot-starter-web", "spring-boot-starter-validation"]
```

**장점**:
- 모든 모듈이 동일한 버전 사용
- IDE 자동완성 지원
- 컴파일 타임 Typo 방지

### 3. 의존성 매트릭스

| From ↓ / To → | bc-* | bc-shared | support-* | bootstrap-* |
|:-------------|:-----|:----------|:---------|:-----------|
| **bc-*** | ❌ | ✅ | ❌ | ❌ |
| **bc-shared** | ❌ | - | ❌ | ❌ |
| **support-*** | ❌ | ❌ | ✅ (common만) | ❌ |
| **bootstrap-*** | ✅ | ✅ | ✅ | - |

**핵심 규칙**:
- BC 간 직접 의존 금지
- bc-shared는 어디에도 의존하지 않음
- bootstrap만 모든 모듈 조립 가능

---

## 마무리

멀티 모듈 프로젝트는 복잡하지만, 명확한 원칙과 Version Catalog 같은 도구를 활용하면 유지보수성을 크게 향상시킬 수 있습니다.

---

## 참고 자료

- Gradle Version Catalog: https://docs.gradle.org/current/userguide/platforms.html
- Gradle Multi-Module: https://docs.gradle.org/current/userguide/multi_project_builds.html
