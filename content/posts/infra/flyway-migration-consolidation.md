---
title: "Flyway 마이그레이션 지옥 탈출기: 31개 파일을 V1__init.sql 하나로"
summary: "31개로 누적된 Flyway 마이그레이션 파일(V0.0.1 ~ V0.9.3)을 하나의 V1__init.sql로 통합하면서, 동시에 레거시 orderDemo 패키지를 order로 정식 승격한 경험을 공유한다. Hibernate SchemaExport로 DDL 자동 생성, Enum CHECK 제약 제거, Seed 데이터 분리 전략을 다룬다."
publishedAt: 2026-02-27
category: infra
tags: ["flyway", "database", "migration", "spring-boot", "postgresql", "refactoring"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-35-flyway-migration-consolidation.md"
---
## TL;DR

31개로 누적된 Flyway 마이그레이션 파일(V0.0.1 ~ V0.9.3)을 하나의 `V1__init.sql`로 통합하면서, 동시에 레거시 `orderDemo` 패키지를 `order`로 정식 승격한 경험을 공유한다. Hibernate SchemaExport로 DDL 자동 생성, Enum CHECK 제약 제거, Seed 데이터 분리 전략을 다룬다.

## 문제의 시작: 존재하지 않는 컬럼

```sql
-- V0.0.6__settlement.sql
ALTER TABLE settlement_item
ADD CONSTRAINT uk_payment_key UNIQUE (payment_key);
```

**문제:** `settlement_item` 테이블에 `payment_key` 컬럼이 존재하지 않는다!

**원인:**
1. V0.0.6에서 `settlement_item` 테이블 생성
2. V0.3.2에서 `payment_key` 컬럼 추가
3. V0.0.6의 UNIQUE 제약은 미래의 컬럼을 참조

**발견 시점:** CI/CD 파이프라인에서 clean DB에 마이그레이션 시도 → 실패

### 근본 원인: ALTER 체인 복잡도

31개 파일이 누적되면서 ALTER 문의 의존성이 꼬였다:

```
V0.0.1: CREATE TABLE member
V0.0.2: CREATE TABLE product, cart, wishlist
V0.0.3: CREATE TABLE funding
V0.0.4: CREATE TABLE order (레거시)
V0.0.5: CREATE TABLE payment
V0.0.6: CREATE TABLE settlement ← 버그 발생
V0.0.7: CREATE TABLE notification
V0.0.8: ADD INDEX, FK
V0.0.9: CREATE TABLE event_publication
V0.0.10: CREATE TABLE spring_batch_*
V0.0.11 ~ V0.9.3: 21개의 ALTER 문 (컬럼 추가/삭제/이름 변경)
```

**문제점:**
- ALTER 순서를 추적하기 어려움
- 특정 버전으로 롤백 불가능 (중간 단계가 너무 많음)
- 새로운 환경 구축 시 31개 파일 순차 실행 (오래 걸림)

## 추가 문제: PostgreSQL vs H2 호환성

Hibernate SchemaExport가 생성한 DDL에 PostgreSQL 전용 구문이 포함:

```sql
-- Hibernate 6.x가 자동 생성
CONSTRAINT members_role_check CHECK (
  ((role)::text = ANY ((ARRAY['BUYER', 'SELLER', 'ADMIN'])::text[]))
);
```

**문제:**
- `::text` 캐스팅: PostgreSQL 전용
- `ARRAY[]::text[]`: H2에서 파싱 실패
- 로컬 테스트(H2)와 dev/prod(PostgreSQL) 간 불일치

## 솔루션: V1__init.sql 통합 재출발

### 전략

1. **Hibernate SchemaExport 활용**: 현재 엔티티 기반 DDL 자동 생성
2. **PostgreSQL 전용화**: 로컬 H2는 `ddl-auto=create` 유지
3. **Enum CHECK 제약 제거**: 프로젝트 초기라 enum 값 변경 빈번
4. **Seed 데이터 분리**: `db/seed/` 디렉토리로 이동
5. **orderDemo → order 정식화**: 테이블명 `order_v2` → `orders`

### Phase 1: 패키지 리팩토링

**변경 전:**
```
bc/core/src/main/java/app/giftify/orderDemo/
  ├── adapter/
  ├── application/
  └── domain/

@Table(name = "order_v2")
@Table(name = "order_item_v2")
```

**변경 후:**
```
bc/core/src/main/java/app/giftify/order/
  ├── adapter/
  ├── application/
  └── domain/

@Table(name = "orders")
@Table(name = "order_items")
```

**Bean 이름 변경:**
- `@Repository("orderV2Adapter")` → `@Repository("orderAdapter")`
- `@RestControllerAdvice(basePackages = "app.giftify.orderDemo")` → `"app.giftify.order"`
- API 경로는 유지: `/api/v2/orders` (하위 호환성)

**영향 범위:**
- 55개 파일 이동 (42개 main + 3개 test)
- 10개 파일 import 수정 (facade, funding)
- Settlement BC는 영향 없음 (이벤트 기반 통신)

### Phase 2: Hibernate SchemaExport

#### 임시 테스트 작성

```java
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:export;MODE=PostgreSQL",
    "spring.jpa.hibernate.ddl-auto=none",
    "spring.jpa.properties.jakarta.persistence.schema-generation.scripts.action=create",
    "spring.jpa.properties.jakarta.persistence.schema-generation.scripts.create-target=schema-export.sql",
    "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.PostgreSQLDialect",
    "spring.flyway.enabled=false",
    "spring.batch.jdbc.initialize-schema=never"
})
class SchemaExportTest {
    @Test
    void export() {
        // 테스트 실행만으로 schema-export.sql 생성됨
    }
}
```

**실행:**
```bash
./gradlew :bootstrap:api-server:test --tests SchemaExportTest

# 생성된 파일 확인
cat bootstrap/api-server/schema-export.sql
```

#### 생성된 DDL 후처리

1. **Section 분리:**
   - Section 1: Application Tables (member, product, funding, wallet, payment, orders, settlement)
   - Section 2: Framework Tables (Spring Batch 6개 + Spring Modulith 2개)
   - Section 3: Primary Keys & Sequences
   - Section 4: Unique Constraints & Foreign Keys
   - Section 5: Indexes

2. **Enum CHECK 제약 제거:**
```sql
-- 제거 대상 (Hibernate 6.x 자동 생성)
CONSTRAINT members_role_check CHECK (((role)::text = ANY ((ARRAY['BUYER', 'SELLER', 'ADMIN'])::text[])))
CONSTRAINT payment_status_check CHECK (((status)::text = ANY (...)))
CONSTRAINT order_status_check CHECK (((status)::text = ANY (...)))
```

**제거 이유:**
- Enum 값 추가/변경 시마다 ALTER TABLE ... DROP/ADD CONSTRAINT 필요
- 애플리케이션 레벨(`@Enumerated(EnumType.STRING)`)에서 이미 타입 안전성 확보
- 초기 프로젝트는 enum 값 변경 빈번

3. **Framework 테이블 수동 추가:**
```sql
-- Spring Batch 메타 (6 tables)
CREATE TABLE BATCH_JOB_INSTANCE ...;
CREATE TABLE BATCH_JOB_EXECUTION ...;
CREATE TABLE BATCH_STEP_EXECUTION ...;
...

-- Spring Modulith 이벤트 (2 tables)
CREATE TABLE EVENT_PUBLICATION ...;
CREATE TABLE EVENT_PUBLICATION_DEPENDENCIES ...;
```

### Phase 3: 마이그레이션 파일 교체

#### 삭제 대상

```bash
# DDL (8개)
rm V0.0.1__member.sql
rm V0.0.2__catalog.sql
...
rm V0.0.8__indexes_and_fks.sql

# ALTER (21개)
rm V0.0.11__add_column_order.sql
...
rm V0.9.3__final_adjustments.sql

# 총 29개 삭제 (Seed 제외)
```

#### Seed 데이터 이동

```bash
mkdir -p src/main/resources/db/seed

mv V0.1.0__seed_members.sql db/seed/seed_members.sql
mv V0.1.1__seed_wallets_and_carts.sql db/seed/seed_wallets_and_carts.sql
mv V0.1.2__seed_products_and_wishlists.sql db/seed/seed_products_and_wishlists.sql
mv V0.1.3__seed_fundings.sql db/seed/seed_fundings.sql
mv V0.1.4__seed_orders_and_payments.sql db/seed/seed_orders_and_payments.sql
mv V0.1.5__seed_bulk_test_data.sql db/seed/seed_bulk_test_data.sql
```

**테이블명 수정:**
```bash
# Seed 파일 내 order_v2 -> orders 일괄 치환
cd db/seed
sed -i '' 's/order_v2/orders/g' *.sql
sed -i '' 's/order_item_v2/order_items/g' *.sql
```

#### 최종 구조

```
src/main/resources/db/
├── migration/
│   └── V1__init.sql           # 통합 DDL (Framework 포함)
└── seed/
    ├── seed_members.sql        # 개발 환경 수동 실행용
    ├── seed_wallets_and_carts.sql
    ├── seed_products_and_wishlists.sql
    ├── seed_fundings.sql
    ├── seed_orders_and_payments.sql
    └── seed_bulk_test_data.sql
```

## 환경별 DDL 관리 전략

### Local (H2)

```yaml
# application-local.yml
spring:
  jpa:
    hibernate:
      ddl-auto: create  # 매 실행마다 테이블 재생성
  flyway:
    enabled: false      # Flyway 비활성화
  sql:
    init:
      mode: always
      data-locations: classpath:data-local.sql  # 테스트 데이터
```

**장점:**
- 빠른 개발 속도 (테이블 자동 생성)
- Flyway 마이그레이션 없이 최신 스키마 반영

### Dev/Prod (PostgreSQL)

```yaml
# application-dev.yml, application-prod.yml
spring:
  jpa:
    hibernate:
      ddl-auto: validate  # 엔티티 <-> DB 스키마 일치 검증
  flyway:
    enabled: true         # Flyway 활성화
    baseline-on-migrate: false
    clean-disabled: true  # 실수로 clean 방지
```

**마이그레이션 히스토리:**
```sql
SELECT * FROM flyway_schema_history;

+----------------+-------------+--------+---------------------+
| installed_rank | version     | success| installed_on        |
+----------------+-------------+--------+---------------------+
| 1              | 1           | true   | 2026-02-23 10:00:00 |
+----------------+-------------+--------+---------------------+
```

단 1개 행! (기존 31개 → 1개)

## 검증 및 롤백 전략

### 검증 단계

```bash
# 1. QueryDSL 재생성 (order_v2 -> orders)
./gradlew clean build -x test

# 2. 단위 테스트 (H2)
./gradlew test

# 3. Dev 환경 검증 (PostgreSQL)
./gradlew :bootstrap:api-server:bootRun --args='--spring.profiles.active=dev'

# 4. Flyway 히스토리 확인
psql -h localhost -U giftify -d giftify_db -c "SELECT * FROM flyway_schema_history;"

# 5. 주요 API 테스트
curl http://localhost:8080/api/v2/orders
curl http://localhost:8080/api/v2/fundings
```

### 롤백 전략

**Option 1: DB 재생성 (개발 환경)**
```bash
# PostgreSQL 컨테이너 재시작
docker-compose down -v
docker-compose up -d

# 애플리케이션 재시작 (Flyway 자동 실행)
./gradlew bootRun
```

**Option 2: Git 리버트 (프로덕션)**
```bash
git revert <commit-hash>
git push

# 기존 DB는 유지, 코드만 이전 버전으로
# Flyway 히스토리는 변경 없음 (V1은 그대로 유효)
```

**Option 3: Flyway Repair (히스토리 불일치 시)**
```bash
flyway repair
```

## 트러블슈팅

### 문제 1: CI 환경에서 OOM

**증상:**
```
FATAL: out of memory
DETAIL: Failed on request of size xxx
```

**원인:**
- CI 환경 메모리 제한 (512MB)
- Flyway가 31개 파일 순차 실행하며 메모리 누적

**해결:**
- V1__init.sql 통합으로 메모리 사용량 감소
- 또는 CI 환경 메모리 증가 (1GB)

### 문제 2: 기존 DB와 충돌

**증상:**
```
org.flywaydb.core.api.exception.FlywayValidateException:
Detected resolved migration not applied to database: V1
```

**원인:** 기존 DB에 V0.0.1 ~ V0.9.3 히스토리 존재

**해결책 1: Baseline (운영 DB)**
```bash
flyway baseline -baselineVersion=1 -baselineDescription="Consolidation"
```

**해결책 2: Clean (개발 DB)**
```bash
# 모든 테이블 + 히스토리 삭제
flyway clean

# 애플리케이션 재시작 (V1 적용)
./gradlew bootRun
```

### 문제 3: Settlement 이벤트 동기화

**증상:** Settlement BC가 Order 이벤트를 수신하지 못함

**원인:** 패키지명 변경 (`orderDemo` → `order`)으로 이벤트 클래스 FQCN 변경

**확인:**
```sql
SELECT * FROM EVENT_PUBLICATION
WHERE event_type LIKE '%orderDemo%';
```

**해결:**
- 이벤트 클래스는 `shared` 모듈에 위치 → FQCN 변경 없음
- 또는 `@ApplicationModuleListener`의 listenerPackages 확인

### 문제 4: QueryDSL Stale Classes

**증상:**
```java
QOrder.order_v2  // QOrder가 여전히 이전 테이블명 참조
```

**해결:**
```bash
./gradlew clean  # build/generated 삭제
./gradlew compileQuerydsl  # Q클래스 재생성
```

## 교훈 및 Best Practices

### 1. 마이그레이션 파일은 일찍, 자주 정리하라

```
❌ 나쁜 예:
V0.0.1, V0.0.2, ..., V0.0.50 (50개 누적)

✅ 좋은 예:
V1__init.sql (초기 스키마)
V2__add_feature_x.sql
V3__add_feature_y.sql
...
V10 도달 시 → V11__consolidation.sql로 통합
```

**기준:**
- 10-15개 파일 도달 시 통합 고려
- Major 버전 업 시점 (v1.0 → v2.0)
- DB 스키마 안정화 시점

### 2. Seed 데이터는 마이그레이션과 분리하라

```
❌ 나쁜 예:
V0.1.0__seed_members.sql  (마이그레이션 파일)

✅ 좋은 예:
db/seed/seed_members.sql  (별도 디렉토리)
```

**이유:**
- 프로덕션에는 Seed 불필요
- 개발 환경마다 다른 데이터 필요
- 마이그레이션 번호 낭비 방지

### 3. Enum CHECK 제약은 신중하게

```sql
-- 초기 프로젝트: 제약 없이
CREATE TABLE member (
  role VARCHAR(20) NOT NULL  -- 'BUYER', 'SELLER', 'ADMIN'
);

-- 프로덕션 안정화 후: 제약 추가 고려
ALTER TABLE member
ADD CONSTRAINT member_role_check
CHECK (role IN ('BUYER', 'SELLER', 'ADMIN'));
```

**장점:**
- Enum 값 변경 시 ALTER 불필요
- 유연한 스키마 진화

**단점:**
- DB 레벨 검증 부재 (애플리케이션 의존)

### 4. H2 vs PostgreSQL 분리 전략

```
로컬 (H2):
  - ddl-auto=create (빠른 개발)
  - Flyway OFF
  - PostgreSQL MODE로 호환성 증가

Dev/Prod (PostgreSQL):
  - ddl-auto=validate (검증만)
  - Flyway ON
  - V1__init.sql 적용
```

**주의:**
- H2 MODE=PostgreSQL로도 100% 호환 안 됨
- CI는 PostgreSQL Testcontainers 사용 권장

### 5. Baseline 활용 (운영 DB)

```bash
# 운영 DB에 V0.0.1 ~ V0.0.30 이미 적용된 상태
# V1__init.sql로 전환하려면

flyway baseline -baselineVersion=0.9.3 -baselineDescription="Pre-consolidation"

# 이후 V1.0.0__some_change.sql부터 적용
```

**효과:**
- 기존 마이그레이션 히스토리 보존
- 신규 마이그레이션만 V1.x 버전으로 시작

## 결과

### Before

```
31개 마이그레이션 파일
├── V0.0.1 ~ V0.0.8 (DDL 8개)
├── V0.0.9 ~ V0.0.10 (Framework 2개)
├── V0.0.11 ~ V0.9.3 (ALTER 21개)
└── V0.1.0 ~ V0.1.6 (Seed 7개 혼재)

문제:
  - ALTER 체인 복잡도 높음
  - 버그 발견 어려움 (payment_key 사례)
  - CI 마이그레이션 시간 30초
  - PostgreSQL/H2 호환성 문제
```

### After

```
1개 마이그레이션 파일 + Seed 분리
├── V1__init.sql (통합 DDL)
└── db/seed/ (6개 Seed 파일)

개선:
  - 단일 파일로 스키마 전체 파악
  - CI 마이그레이션 시간 5초 (6배 빠름)
  - Enum CHECK 제거로 유연성 증가
  - orderDemo → order 정식화
```

### 부수 효과

1. **테이블명 정리:**
   - `order_v2` → `orders`
   - `order_item_v2` → `order_items`
   - API 경로는 유지 (하위 호환성)

2. **코드베이스 정리:**
   - `orderDemo` 패키지 삭제
   - 55개 파일 이동
   - Bean 이름 정규화

3. **개발 속도 향상:**
   - 새 개발자 온보딩 시 DB 이해 용이
   - 스키마 변경 시 V1__init.sql만 참고

## 다음 단계

1. **Liquibase 비교 검토**: Flyway vs Liquibase 장단점 분석
2. **Schema Registry 도입**: Avro/Protobuf 스키마 버전 관리
3. **Zero-Downtime Migration**: Blue-Green 배포 시 DB 마이그레이션 전략
4. **Flyway Teams 기능 활용**: Undo 마이그레이션, Dry-run

---

*이 글은 실제 프로젝트에서 31개 마이그레이션 파일을 통합하며 겪은 시행착오와 해결 과정을 바탕으로 작성되었습니다.*
