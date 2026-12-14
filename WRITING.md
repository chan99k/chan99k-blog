# WRITING.md — 콘텐츠 작성 가이드

> chan99k's 블로그에 포스팅을 작성할 때 참조하는 문서.
> Velite 스키마(velite.config.ts) 기준 — 스키마 변경 시 이 문서도 함께 갱신할 것.

---

## 디렉터리 구조

```
content/
├── posts/{category}/   -- 카테고리 디렉터리. 현재 목록은 `ls content/posts`
└── projects/
    └── *.mdx           -- 프로젝트 쇼케이스 (Giftify, WashFit, bitz 등)
```

**파일명 규칙**: `kebab-case.md` 또는 `kebab-case.mdx` (포스트). 프로젝트는 `.mdx`
파일명이 곧 URL slug가 된다. 한번 발행하면 변경하지 않는다.

```
-- 좋은 예
spring-idempotency-design.mdx        → /blog/spring-idempotency-design
pgvector-ivfflat-vs-hnsw.mdx         → /blog/pgvector-ivfflat-vs-hnsw

-- 나쁜 예
SpringIdempotency.mdx                 -- PascalCase 불가
멱등성_설계.mdx                        -- 한글/언더스코어 불가
```

---

## 포스팅 (posts) frontmatter

```yaml
---
title: "제목을 여기에"          # 필수, max 100자, 따옴표로 감쌀 것
summary: "한두 문장 요약"        # 필수, max 300자, 목록 페이지·SEO에 사용됨
publishedAt: "2026-01-15"       # 필수, ISO 날짜 (YYYY-MM-DD)
category: spring                # 필수, 아래 허용값 참조
tags: [spring, redis]           # 필수, 1~10개, 소문자 kebab-case
status: published               # 필수, published | preview | draft (draft는 404, preview는 제목/요약만 공개)

# 선택
updatedAt: "2026-02-01"         # 내용 수정 시 갱신
featured: true                  # 메인 페이지 노출 여부 (기본 false)
coverImage: /images/posts/xxx.png  # OG 이미지 등에 사용
project: giftify                # 이 글이 속한 프로젝트 slug (content/projects)
series: "JPA 식별자 다시 보기"    # 시리즈 이름, max 60자. 같은 문자열끼리 한 시리즈
seriesOrder: 2                  # 시리즈 안의 순서(1부터). 비우면 번호 붙은 글 뒤에 날짜 순
---
```

### series 규칙

- 프로젝트, 카테고리, 태그와 별개로 "차례대로 읽는 글"을 묶는다. 한 글은 시리즈 하나에만 든다
- 이름은 화면(글 머리의 시리즈 상자)에 그대로 보인다. 같은 시리즈의 글은 글자 하나까지 같게 쓴다
- 시리즈 글에서는 글 아래 앞글/뒷글이 카테고리 순서 대신 시리즈 순서를 따른다.
  보이는 글이 그 글 하나뿐이면 카테고리 순서로 돌아간다
- 목록에는 보이는 글만 든다. 빌드에서는 published 만, `npm run dev` 에서는 draft 도 보인다.
  draft 글은 번호를 차지하지 않으므로 화면의 "2 / 3" 은 발행된 글 기준이다

### category 허용값

`velite.config.ts`의 `CATEGORIES`가 SSOT다. 허용값을 이 문서에 베끼지 않는다.
사본 4곳의 동기화는 `src/lib/categories-sync.test.ts`가 검사한다.

category는 URL 계층에 영향을 주지 않는다 (파일 위치가 결정).
필터/탐색 UI에서만 사용된다.

### tags 규칙

- 소문자 영문, 숫자, 하이픈만 허용: `spring-boot`, `redis`, `pgvector`
- 기술명은 공식 표기를 소문자로: `postgresql` (not `PostgreSQL`)
- 1~10개 사이, 핵심 키워드만

```yaml
-- 좋은 예
tags: [spring, redis, idempotency, event-driven]

-- 나쁜 예
tags: [Spring Boot, Redis, 멱등성]   -- 대문자·한글 불가
tags: []                              -- 최소 1개 필요
```

---

## 프로젝트 (projects) frontmatter

```yaml
---
title: "Giftify"                          # 필수
summary: "한두 문장 프로젝트 설명"          # 필수, max 300자
role: "팀 리더, 백엔드 개발"               # 필수
techStack: [Spring Boot, Redis, PostgreSQL] # 필수
startDate: "2025-09-01"                   # 필수
status: completed                         # 필수: completed | in-progress | archived

# 선택
endDate: "2026-01-31"
github: "https://github.com/..."
demo: "https://..."
featured: true                            # 랜딩 쇼케이스 노출 (기본 false)
teamSize: 5
highlights:                               # 쇼케이스 카드에 표시되는 핵심 성과
  - "3계층 멱등성 설계로 결제 중복 처리 방지"
  - "Spring Batch ETL — 37만건 → 2만건 필터링"
coverImage: /images/projects/giftify.png
scene:                                    # 첫 화면 장면의 문구 (아래 참고)
  host: "프로그래머스 데브코스 심화 4기"
  paragraphs: ["설명 문단"]
  brags:
    - { id: "payment", tag: "결제", title: "카드 제목", body: "카드 본문" }
---
```

`highlights`는 쇼케이스 카드에 bullet로 표시된다. 3~5개, 측정 수치 포함 권장.

### 첫 화면 장면의 문구 (`scene`)

첫 화면(`/`)의 프로젝트 장면에 나오는 글자(기관, 설명 문단, 카드 제목과 본문, 근거의 이름과 값)는
프로젝트 파일의 `scene` 이 갖는다. 문구를 고칠 때 코드(`src/components/landing/scenes/`)를 열지 않는다.
코드에는 그림과 색(구성)만 있다. 스키마는 `velite.config.ts` 의 `scene` 이 SSOT다.

- `period` 를 비우면 기간은 `startDate`, `endDate` 에서 계산한다
- `evidence` 는 `bars`(막대, `value` 0~100 은 길이, `display` 는 적는 값), `flow`(노드 목록),
  `recording`(`src` 가 없으면 카드를 내보내지 않는다) 중 하나다
- `draft: true` 이거나 `showOnLanding: false` 인 프로젝트의 `scene` 은 산출물에 나가지 않는다.
  빌드의 `check-draft-leak.mjs` 가 12자 이상의 문구를 찾아 막는다
- 장면 구성(`src/components/landing/scenes/index.ts` 의 `SCENES`)이 아직 없는 프로젝트의 `scene` 도
  나가지 않는다. 그 프로젝트는 기본 장면(제목과 요약)으로 나온다. 그래서 구성보다 문구를 먼저 써 둬도 된다.
  공개되는 시점은 `SCENES` 에 줄을 더하는 커밋이다(C9K-447)
- frontmatter 의 `#` 주석은 화면에 나가지 않는다. 소유자가 확인할 자리를 거기에 남긴다

---

## MDX 본문 작성 규칙

### 헤딩 구조

```markdown
# 제목 (frontmatter title과 동일 — 본문에는 생략 가능)

## 개요                    -- H2: 최상위 섹션
### 세부 항목              -- H3: 하위 섹션
#### 추가 분류             -- H4: 그 이하 (남용하지 않을 것)
```

H2가 TOC의 최상위 항목이 된다.

### 코드 블록

언어 명시 필수. rehype-pretty-code가 구문 강조를 처리한다.

````markdown
```kotlin
// 코드 블록 예시
fun main() {
    println("Hello")
}
```

```sql
SELECT * FROM post_chunks
ORDER BY embedding <=> '[...]'::vector
LIMIT 5;
```

```bash
# 터미널 명령
npm run velite   # velite build --strict. 플래그 없는 velite build 는 스키마 오류에도 exit 0
```
````

파일명 표시가 필요한 경우:

````markdown
```typescript title="src/lib/content.ts"
export { posts } from '.velite'
```
````

### 이미지

손 그림 사진, 직접 그린 SVG 같은 이미지는 글 파일 옆에 두고 상대 경로로 건다(C9K-416). `.md`, `.mdx` 모두 같다.

```markdown
![대체 텍스트](./spring-idempotency-flow.png)
```

- 빌드(velite)가 파일을 `public/static/` 에 `이름-해시.확장자` 로 복사하고 본문의 주소를 바꾼다. `public/static/` 은 산출물이라 git 에 넣지 않는다
- 파일 이름에는 공백을 넣지 않는다. 넣었다면 경로를 꺾쇠로 감싼다(`![설명](<./손 그림.png>)`). 한글 이름은 그대로 된다
- draft, preview 글만 가리키는 이미지와 지운 글이 남긴 복사본은 빌드 직후 `out/` 에서 지운다(`scripts/asset-leak.mjs`). 발행하면 함께 나간다
- 그림은 원본 크기보다 크게 늘리지 않고 본문 폭을 넘으면 줄인다. 폰으로 찍은 손 그림은 올리기 전에 긴 변 2000px 안쪽으로 줄여 둔다(원본 그대로 서빙한다)
- 이미지 파일에는 라이트, 다크 테마가 따로 적용되지 않는다. 투명 배경 SVG 는 어두운 화면에서 안 보일 수 있으니 배경을 채운다
- 상자와 화살표 그림은 가능하면 ```mermaid 코드 블록으로 쓴다. 테마를 따라가고 원문이 채팅 근거 자료에 텍스트로 남는다
- 대체 텍스트는 반드시 작성 (접근성 + AI 독해). 채팅 근거 자료에는 그림 내용이 아니라 대체 텍스트만 들어간다

`public/images/` 에 두고 절대 경로(`/images/...`)로 거는 예전 방식도 동작하지만, 글과 이미지가 떨어져 있어 새 글에는 쓰지 않는다.

### 콜아웃 (강조 블록)

표준 blockquote로 작성. 향후 MDX 컴포넌트로 교체 예정.

```markdown
> **Note**: 여기에 중요한 내용

> **Warning**: 주의할 내용
```

---

## 발행 워크플로우

```
1. content/posts/{category}/{slug}.md (또는 .mdx) 파일 생성
2. frontmatter 작성 — status: draft 로 시작
3. 본문 작성
4. status: published 로 변경
5. git commit → Cloudflare Pages 자동 빌드·배포
```

`status: draft` 상태의 파일은 상세 주소가 404로 처리되고 목록, sitemap, feed에서도 제외된다.
로컬에서 draft 미리보기가 필요한 경우 `npm run dev` — Velite watch 모드에서 draft도 포함.

`status: preview`는 draft와 다르다. 상세 주소는 실제로 열리며 제목, 요약, "준비 중" 안내만
보이고 본문은 렌더링되지 않는다(검색엔진에는 noindex). 목록, sitemap, feed, 이전/다음 글에는
여전히 나오지 않고 링크로만 들어온다. 포트폴리오/이력서에 글 주소를 먼저 공개해야 할 때
쓴다 (2026-10-27 설계, career 리포 블로그-준비중-상태-설계.md B안).

---

## 자동 생성 필드 (frontmatter 작성 불필요)

Velite가 빌드 시 자동으로 계산한다.

| 필드 | 생성 방식 |
|------|----------|
| `slug` | 파일명에서 자동 추출 (확장자 제외) |
| `toc` | 본문 헤딩(H2/H3) 파싱 |
| `readingTime` | 단어 수 ÷ 200 (분) |
| `wordCount` | 공백 기준 단어 수 |
| `permalink` | `/blog/{slug}` |
| `code` | MDX 컴파일 결과 |

---

## 빌드 검증

```bash
# 스키마 검증 + 빌드
npm run velite   # velite build --strict. 플래그 없는 velite build 는 스키마 오류에도 exit 0

# 오류 예시
content/posts/spring/my-post.mdx
 error Required  title        -- title 누락
 error Invalid enum value     -- category 오타
```

빌드 오류가 있으면 `next build`도 실패한다.
frontmatter 오타는 배포 전에 반드시 잡힌다.
