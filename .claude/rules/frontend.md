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
npm run build   # velite build && next build (2단계, 순서 고정)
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
  `home/InviteNotice`, 면접 `interview/*`, 오늘의 질문 `today/*`)
- 목록 페이지 패턴: 서버 페이지가 데이터를 조회해 카드 게시판(`board/*`)에 props로 전달.
  셸처럼 클라이언트에서 목록이 필요한 곳은 `/shell-index.json` 을 받아 쓴다
  (`@/lib/content` 를 클라이언트 컴포넌트에서 import 하면 draft 원본이 번들에 박힌다)
- MDX 커스텀 컴포넌트는 `src/components/mdx/`에 두고 `index.ts`로 재수출,
  루트 `mdx-components.tsx`에 등록

## 스타일

- Tailwind CSS 4 — 디자인 토큰은 `src/app/globals.css`의 `@theme` 블록에 정의 (별도 config 파일 없음)
- 색상·타이포는 ADR-005/006/009 팔레트를 따른다. 임의 hex 하드코딩 금지
- 다크모드는 hydration-safe 패턴 유지 (`suppressHydrationWarning` + 인라인 스크립트)
- 폰트는 `next/font/local` + `src/fonts/` woff2 (ADR-025) — @fontsource CSS import 금지.
  `next/font/google` 도 금지(빌드마다 Google Fonts 접속이 필요해 받기 실패가 빌드 실패가 된다, C9K-421).
  글꼴을 추가하면 지금 쓰는 굵기와 스타일만 넣고 OFL 라이선스 파일을 같은 폴더에 둔다. 서브셋은 `next/font/google` 의
  `subsets` 가 preload 범위일 뿐이라 실제 포함 범위(화면에 그리는 글리프 전부, 예: 한글 조각)를 기준으로 정한다.
  `next/font/local` 은 unicode-range 를 못 받으므로 조각이 여럿이면 Pretendard 처럼 CSS 로 둔다
- 팔레트는 `globals.css`가 유일한 정의다. 면접 UI가 Next로 흡수되면서(2026-08-15)
  SPA의 팔레트 사본과 이중정의 부채가 함께 사라졌다
