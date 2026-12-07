---
paths:
  - "src/app/**"
  - "src/components/**"
  - "src/fonts/**"
  - "src/lib/**"
  - "next.config.ts"
  - "mdx-components.tsx"
---

# Frontend 규칙 — Next.js 16 SSG

`src/**` 작업 시 적용. Next.js API가 학습 데이터와 다를 수 있으므로
루트 `AGENTS.md` 지침대로 **`node_modules/next/dist/docs/` 가이드를 먼저 확인**한다.

## 아키텍처 제약 (output: 'export')

이 프로젝트는 순수 SSG다 (`next.config.ts`의 `output: 'export'`, ADR-031).

- 서버 런타임 없음 — Route Handler는 빌드타임 정적 생성만 가능 (`feed.xml` 방식)
- `next/image` 최적화 서버 없음 — 이미지 최적화는 빌드타임 처리 (ADR-029)
- **`generateStaticParams`가 빈 배열을 반환하면 빌드 실패.** 그렇다고 draft slug를 넣으면
  안 된다 — slug마다 파일이 생겨 draft 주소가 404 안내를 그리면서 상태 코드 200으로 열린다(C9K-437).
  slug 생성에는 `getAllPostSlugs`/`getAllTagSlugs`/`getAllProjectSlugs`(production은 draft 제외,
  글은 dev에서만 draft 포함)를 `withEmptyPlaceholder()`로 감싸 쓴다. 보이는 항목이 0건일 때만
  자리표시 `_none`이 들어가고 postbuild의 `scripts/prune-placeholder.mjs`가 산출물에서 지운다.
  렌더링의 draft 404 가드는 dev 미리보기 때문에 그대로 둔다
- AI 면접 UI는 이 Next 앱 안에 있고(`src/components/interview/`, 페이지는 `/interview`, owner 전용), 동적인 부분은 전부
  `/api/*` 호출로만 나간다 — 클라이언트 컴포넌트라 SSG를 깨지 않는다. 서버 로직은
  같은 오리진의 Worker(`workers/interview/`)가 맡는다
- 면접 질문의 SSOT는 워커 도메인(`@interview-domain/interview/Question`)이다. 블로그는
  빌드타임에 표시용 사본만 받고, 전송 시 질문 텍스트가 아니라 id를 보낸다

## 빌드 파이프라인

```bash
npm run build   # velite build --strict && next build (2단계, 순서 고정)
```

- Turbopack은 webpack() 훅을 무시하므로 Velite는 반드시 선행 별도 실행 (ADR-031)
- 콘텐츠 데이터는 `.velite/`에서 import — `content/`의 mdx를 직접 읽지 않는다

## 콘텐츠 접근 규칙

콘텐츠는 **반드시 `src/lib/content.ts` 헬퍼를 통해서만** 접근한다.

| 용도 | 헬퍼 | draft 포함 여부 |
|------|------|----------------|
| 목록/featured/카테고리 | `getAllPosts`, `getFeaturedPosts`, `getPostsByCategory`, `getAllProjects`, `getFeaturedProjects` | 제외 (published만) |
| `generateStaticParams` 전용 | `getAllPostSlugs`, `getAllTagSlugs`, `getAllProjectSlugs` + `withEmptyPlaceholder` | 제외 (글은 dev에서만 포함) |
| 상세 조회 | `getPostBySlug`, `getProjectBySlug` | 포함 — 호출부에서 가드 필수 |

### draft 이중 가드 (필수 패턴)

`getPostBySlug`/`getProjectBySlug`를 쓰는 상세 페이지는 **두 곳 모두** 가드한다:

1. **렌더링**: `if (!post || post.status !== 'published') notFound()`
2. **`generateMetadata`**: 동일 조건에서 `generate*Metadata(undefined)` 폴백 —
   누락 시 draft의 제목·요약이 404 페이지의 OG 메타로 누출된다 (2026-07-10 실사고 수정됨)

새 상세 라우트나 새 컬렉션 추가 시 이 체크리스트를 반드시 적용한다.
sitemap·feed·목록류 신규 코드는 published-only 헬퍼만 사용한다.

## 컴포넌트 규칙

- **Server Component가 기본.** `'use client'`는 상호작용이 필요한 말단에만
  (현재: 셸 `shell/*`, 채팅바 `chat/*`, `board/CardRow`, `TableOfContents`, `Giscus`,
  `home/InviteNotice`, 본문 그림 `mdx/Mermaid`, 면접 `interview/*`, 오늘의 질문 `today/*`, 운영 화면 `ops/*`)
- 목록 페이지 패턴: 서버 페이지가 데이터를 조회해 카드 게시판(`board/*`)에 props로 전달.
  셸처럼 클라이언트에서 목록이 필요한 곳은 `/shell-index.json` 을 받아 쓴다
  (`@/lib/content` 를 클라이언트 컴포넌트에서 import 하면 draft 원본이 번들에 박힌다)
- MDX 커스텀 컴포넌트는 `src/components/mdx/`에 두고 `index.ts`로 재수출,
  루트 `mdx-components.tsx`에 등록

## 스타일

- Tailwind CSS 4 — 디자인 토큰은 `src/app/globals.css`의 `@theme` 블록에 정의 (별도 config 파일 없음)
- Tailwind 는 자동 소스 감지를 끈 허용 목록 방식이다(`@import "tailwindcss" source(none)` + `@source`, PR #62 후속).
  스캔 대상은 `src/`, `content/`, 루트 `mdx-components.tsx` 뿐이다. 클래스 문자열이 다른 곳에 생기면 `globals.css` 에
  `@source` 를 더한다. `src/` 안의 `.ts`/`.tsx` 는 테스트 포함 전부 스캔되니, 문서용 백틱 예시나 깨진 클래스 후보
  (`--width-` 뒤에 별표를 붙인 자리표시 등)를 문자열 리터럴로 적지 않는다(`globals-css.test.ts` 가 조각으로 조립하는 이유)
- 색상·타이포는 ADR-005/006/009 팔레트를 따른다. 임의 hex 하드코딩 금지
- 다크모드는 hydration-safe 패턴 유지 (`suppressHydrationWarning` + 인라인 스크립트)
- 폰트 파일은 `src/fonts/` 에 두고 레포에서 서빙한다(self-host, ADR-025). 들이는 방식은 둘이다:
  - 파일이 하나뿐이거나 굵기, 스타일별로 몇 개면 `next/font/local` (JetBrains Mono, Pretendard 라틴)
  - unicode-range 조각이 여럿이면 `src/fonts/<글꼴>/` 에 넣은 CSS 를 `layout.tsx` 에서 import 한다
    (Pretendard Variable 동적 서브셋, IBM Plex Sans KR). `next/font/local` 은 unicode-range 를 못 받는다
  - 금지: `@fontsource/*` 패키지(node_modules)의 CSS import(render-blocking 2단계 체인, ADR-025),
    `next/font/google`(빌드마다 Google Fonts 접속이 필요해 받기 실패가 빌드 실패가 된다, C9K-421)
- 글꼴을 추가하면 지금 쓰는 굵기와 스타일만 넣고 OFL 라이선스 파일을 같은 폴더에 둔다. 서브셋은 `next/font/google` 의
  `subsets` 가 preload 범위일 뿐이라 실제 포함 범위(화면에 그리는 글리프 전부, 예: 한글 조각)를 기준으로 정한다
- 모든 페이지에서 쓰이지 않는 면(예: JetBrains Mono 700 이탤릭)은 별도 `localFont` 로 떼어 `preload: false` 를 준다.
  떼기 전에 그 면을 쓰는 곳을 찾는다. 400 이탤릭은 모바일 상단바 로고의 's(`MobileTopBar.tsx`)가 md 미만 모든
  페이지에서 써서 preload 쪽에 둔다.
  같은 family 로 묶이도록 두 호출의 `declarations` 에 같은 `font-family` 를 준다(`layout.tsx`). Turbopack 은
  `variable` 값을 이 이름이 아니라 JS 변수 이름으로 만들므로 `globals.css` 토큰에 family 이름을 직접 적는다
- 라틴 전용 글꼴을 쓰는 스택(`--font-code`, `--font-label`)은 그 다음에 `var(--font-ibm-plex-kr)` 를 둔다.
  빠지면 한글이 OS 글꼴로 그려진다(C9K-466)
- 팔레트는 `globals.css`가 유일한 정의다. 면접 UI가 Next로 흡수되면서(2026-08-15)
  SPA의 팔레트 사본과 이중정의 부채가 함께 사라졌다

### 폭 토큰 3티어

폭은 `globals.css` `@theme` 의 토큰으로 정한다. 신규 코드는 임의 px 나 rem 을 `max-w-[...]` 에 쓰지 않는다.

| 토큰 | 값 | 쓰는 곳 |
|------|----|---------|
| `--width-narrow` | 640px | 폼, 404, 정의형 값 컬럼 |
| `--width-content` | 860px | 본문 읽기 폭 (글 상세, 프로젝트 상세의 article, `/write` 안내 화면) |
| `--width-wide` | 1200px | 목록, 그리드, 페이지 셸 |

- 페이지 구조는 둘로 나뉜다. 목록과 프로젝트 상세는 `--width-wide` 래퍼에 좌우 여백
  `--spacing-page-mobile` / `--spacing-page` 를 두고, 프로젝트 상세는 그 안쪽 article 에 content 폭을 건다.
  글 상세(`blog/[slug]`)는 wide 래퍼 없이 article 자체가 content 폭과 여백을 함께 가진다
- 셸 크기 토큰 `--width-rail`, `--width-sidebar`, `--height-topbar` 는 폭 3티어와 별개다.
  콘텐츠 폭을 거기서 빼 쓰지 않는다
- 알려진 부채(기존 예외, 코드는 아직 고치지 않았다):
  - 면접 계열 화면의 `max-w-[720px]` (`InterviewEntry`, `history/HistoryScreen`, `review/ReviewScreen`,
    `today/TodayQuestion`)와 narrow 와 같은 값을 하드코딩한 `max-w-[640px]` (`InterviewEntry`)
  - 텍스트 measure 용 `max-w-[34rem]`, `[38rem]` (`InterviewEntry`, `QuestionSpotlight`)
  - `globals.css` 안의 `max-width` 860px, 1040px, `min(720px, 100%)`

### 셸 flex 함정: mx-auto 자식에는 w-full

`.shell-main` 은 `flex-direction: column` 이다(`globals.css`). 부모가 column flex 이면
`mx-auto` 가 걸린 자식은 `align-self: stretch` 가 적용되지 않고 내용 폭에 맞춰 줄어든다(shrink-to-fit).
`max-w-[var(--width-*)]` 만 쓰면 내용이 짧은 페이지가 가운데에서 좁게 쪼그라든다.

- 부모가 flex 또는 grid 이면(`main` 의 직계 자식 포함) `mx-auto` 와 함께 `w-full` 을 붙인다.
  인라인 스타일이면 `width: "100%"`
- 부모가 일반 block 이면 해당 없다
