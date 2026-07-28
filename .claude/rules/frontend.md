# Frontend 규칙 — Next.js 16 SSG

`src/**` 작업 시 적용. Next.js API가 학습 데이터와 다를 수 있으므로
루트 `AGENTS.md` 지침대로 **`node_modules/next/dist/docs/` 가이드를 먼저 확인**한다.

## 아키텍처 제약 (output: 'export')

이 프로젝트는 순수 SSG다 (`next.config.ts`의 `output: 'export'`, ADR-031).

- 서버 런타임 없음 — Route Handler는 빌드타임 정적 생성만 가능 (`feed.xml` 방식)
- `next/image` 최적화 서버 없음 — 이미지 최적화는 빌드타임 처리 (ADR-029)
- **`generateStaticParams`가 빈 배열을 반환하면 빌드 실패** —
  slug 생성에는 draft 포함 헬퍼(`getAllPostSlugs`/`getAllProjectSlugs`)를 쓰고,
  렌더링에서 draft를 404 처리한다
- 동적 기능(조회수, AI 면접)은 Phase 2에서 별도 서브도메인/Workers로 분리 — SSG를 깨지 않는다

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
| `generateStaticParams` 전용 | `getAllPostSlugs`, `getAllProjectSlugs` | 포함 |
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
  (현재: `BlogListClient`, `ThemeToggle`, `TableOfContents`, `Giscus`)
- 목록 페이지 패턴: 서버 페이지가 데이터를 조회해 클라이언트 컴포넌트에 props로 전달
- MDX 커스텀 컴포넌트는 `src/components/mdx/`에 두고 `index.ts`로 재수출,
  루트 `mdx-components.tsx`에 등록

## 스타일

- Tailwind CSS 4 — 디자인 토큰은 `src/app/globals.css`의 `@theme` 블록에 정의 (별도 config 파일 없음)
- 색상·타이포는 ADR-005/006/009 팔레트를 따른다. 임의 hex 하드코딩 금지
- 다크모드는 hydration-safe 패턴 유지 (`suppressHydrationWarning` + 인라인 스크립트)
- 폰트는 `next/font/local` + `src/fonts/` woff2 (ADR-025) — @fontsource CSS import 금지
- **팔레트 이중정의 동기화**: interview SPA(`workers/interview/web/src/styles.css`)는 pixel-match
  목적으로 `globals.css @theme` 팔레트를 복사해 둔다. 색상 토큰을 바꾸면 **양쪽을 함께 수정**한다
  (누락 시 CTA→진입 프레임 전환에서 색상 점프). 재검토 트리거는 styles.css 상단 NOTE 참조
