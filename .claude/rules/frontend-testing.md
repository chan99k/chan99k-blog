# Frontend 테스트 규칙

`src/**` 테스트 및 검증 작업 시 적용.

## 현재 상태 (2026-07-10)

자동화된 테스트 프레임워크 없음. main 직커밋 + push 즉시 프로덕션 배포 구조이므로,
**빌드 통과가 최소 안전망**이다.

## 커밋 전 필수 검증

```bash
npm run build        # velite 스키마 검증 + TypeScript + SSG 생성 — 실패 시 커밋 금지
npx eslint .         # lint
```

`src/**` 또는 `content/**`를 수정한 커밋은 예외 없이 로컬 빌드 통과 후 커밋한다.

## draft 누출 스모크 (자동 — 2026-07-10 스크립트화)

`scripts/check-draft-leak.mjs`가 `postbuild`로 자동 실행된다 — `npm run build`가
성공해도 누출이 있으면 exit 1로 실패하므로 별도 수동 절차가 필요 없다.

검사 내용 (draft = `posts.status !== 'published'`, `projects.draft === true`):

1. `out/` 전체 텍스트 산출물에 draft의 title/summary 미등장 (HTML escape 변형 포함)
2. draft 페이지 `<title>`이 404 폴백인지
3. sitemap.xml / feed.xml에 draft 슬러그 부재

단독 실행: `node scripts/check-draft-leak.mjs` (빌드 산출물 필요).
draft 가드 코드(`content.ts`, `[slug]/page.tsx`, `metadata.ts`)를 수정했다면
draft 콘텐츠가 최소 1건 존재하는 상태에서 빌드해 이 검사가 실제로 도는지 확인한다.

## 테스트 프레임워크 도입 시 (미결)

콘텐츠·컴포넌트가 늘어나 회귀가 반복되면 도입을 검토한다:

- 단위/컴포넌트: Vitest + React Testing Library
- 1순위 대상: draft 필터링 헬퍼(`content.ts`), metadata 생성(`metadata.ts`) —
  누출 사고 이력이 있는 로직부터
- E2E(Playwright)는 Phase 2 동적 기능 도입 전까지 보류

도입 시 이 문서를 실제 규칙으로 갱신한다.
