---
title: "Character Set과 Collation (feat. UTF-8)"
summary: "Character Set은 문자를 숫자에 매핑하는 규칙이고, Collation은 그 문자들을 정렬/비교하는 규칙이다. 이 둘을 혼동하면 한글이 깨지고, 검색이 오작동하고, 인덱스가 무용지물이 된다."
publishedAt: 2026-03-07
category: cs
tags: ["cs"]
status: draft
source: "vault:01-Projects/blog/drafts/Character Set과 Collation (feat. UTF-8).md"
---
## TL;DR

Character Set은 문자를 숫자에 매핑하는 규칙이고, Collation은 그 문자들을 정렬/비교하는 규칙이다. 이 둘을 혼동하면 한글이 깨지고, 검색이 오작동하고, 인덱스가 무용지물이 된다.

---

## 1. Character Set이란?

문자 -> 코드 포인트(숫자)의 매핑 규칙.

### 1.1 역사적 흐름

```
ASCII (1963)     7bit, 128문자 (영어만)
    |
ISO-8859-1       8bit, 256문자 (서유럽어)
    |
EUC-KR / CP949   2byte, 한글 지원 (한국 전용)
    |
Unicode (1991)   전 세계 문자 통합 매핑
    |
UTF-8 (1993)     Unicode의 가변 길이 인코딩
```

### 1.2 UTF-8의 구조

```
// [TODO: UTF-8 인코딩 규칙]
U+0000~U+007F:   0xxxxxxx                (1 byte, ASCII 호환)
U+0080~U+07FF:   110xxxxx 10xxxxxx       (2 bytes)
U+0800~U+FFFF:   1110xxxx 10xxxxxx 10xx  (3 bytes, 한글 여기)
U+10000~U+10FFFF: 11110xxx ...           (4 bytes, 이모지)
```

- [TODO: 한글 "가"의 UTF-8 인코딩 과정 예시]
- [TODO: 왜 UTF-8이 사실상 표준이 되었는가 (ASCII 호환, 바이트 순서 무관)]

---

## 2. Collation이란?

문자의 **정렬(ORDER BY)**과 **비교(WHERE =)**에 사용되는 규칙.

### 2.1 MySQL의 Collation

| Collation | 특성 | 예시 |
|-----------|------|------|
| utf8mb4_general_ci | [TODO] | 'a' = 'A', 빠름, 부정확 |
| utf8mb4_unicode_ci | [TODO] | Unicode 표준 정렬 |
| utf8mb4_0900_ai_ci | [TODO] | MySQL 8 기본값 |
| utf8mb4_bin | [TODO] | 바이너리 비교, 대소문자 구분 |

- `ci` = case-insensitive, `ai` = accent-insensitive
- [TODO: utf8 vs utf8mb4 -- MySQL의 3byte UTF-8 실수]

### 2.2 Collation이 실무에서 문제를 일으키는 경우

```sql
-- [TODO: Collation 불일치로 인한 문제 예시]
-- 테이블 A (utf8mb4_general_ci) JOIN 테이블 B (utf8mb4_unicode_ci)
-- -> "Illegal mix of collations" 에러
```

- [TODO: 대소문자 구분 검색이 안 되는 문제]
- [TODO: 한글 자모 분리 정렬 문제]

---

## 3. PostgreSQL에서의 Collation

```sql
-- [TODO: PostgreSQL Collation 설정]
-- LC_COLLATE, LC_CTYPE 설정
-- ICU Collation (PostgreSQL 15+)
```

- [TODO: MySQL과 PostgreSQL의 Collation 차이점]

---

## 4. 프로그래밍 언어에서의 인코딩

### 4.1 Java / Kotlin

- [TODO: Java의 char = UTF-16 (2 bytes)]
- [TODO: String.getBytes("UTF-8") 변환]
- [TODO: Surrogate Pair -- 이모지 처리 주의점]

### 4.2 JavaScript

- [TODO: JS 문자열 = UTF-16]
- [TODO: TextEncoder/TextDecoder API]

---

## 5. 실무 체크리스트

- [ ] [TODO: DB 생성 시 CHARACTER SET utf8mb4 명시]
- [ ] [TODO: 커넥션 문자셋 설정 (JDBC URL, application.yml)]
- [ ] [TODO: HTTP Content-Type 헤더에 charset=utf-8 명시]
- [ ] [TODO: 파일 저장 시 BOM 유무 결정]

---

## References

- [TODO: The Absolute Minimum Every Developer Must Know About Unicode - Joel Spolsky]
- [TODO: MySQL 8.0 Reference Manual - Character Sets]
- [TODO: Unicode Standard - unicode.org]
