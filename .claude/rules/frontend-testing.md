---
paths:
  - "src/app/**"
  - "src/components/**"
  - "src/lib/**"
  - "scripts/check-draft-leak.mjs"
---

# Frontend 테스트 규칙

`src/**` 테스트 및 검증 작업 시 적용.

## 현재 상태 (2026-07-10)

Vitest 도입됨 (대상: `content.ts` draft 필터링, `metadata.ts` 메타 생성). 건수는 `npm test` 결과를 본다.
로컬 워킹트리를 그대로 배포하는 구조(push는 배포가 아니다, `git.md`)이므로 **빌드+테스트 통과가 안전망**이다.
CI(GitHub Actions `test.yml`)는 main push 와 PR 마다 두 잡을 돌린다. root 잡은 `velite build`, `npm test`, eslint,
worker 잡은 `workers/interview` 의 `npm test` 와 `typecheck:local` 이다. 문서만 바뀐 push 와 PR(`*.md`, `docs/`,
`design-artifacts/`, 단 `content/` 와 `SOUL.md` 는 돈다)는 건너뛴다. 배포를 막지 않는다.
`next build` 와 `check-draft-leak`(postbuild)은 CI 범위 밖이고 로컬 `npm run build` 책임이다. 커밋 전 검증은 여전히 로컬 책임이다.

## 커밋 전 필수 검증

```bash
npm run build        # velite 스키마 검증 + TypeScript + SSG 생성 + draft 누출 스모크(postbuild)
npm test             # vitest run — 단위 테스트
npx eslint .         # lint
```

`src/**` 또는 `content/**`를 수정한 커밋은 예외 없이 로컬 빌드 통과 후 커밋한다.

## 단위 테스트 규칙

- 위치: 소스 옆 co-locate (`src/lib/content.test.ts`), 설정: `vitest.config.ts` (node 환경)
- **`.velite` 실데이터를 테스트에서 직접 쓰지 않는다** — `vi.mock('../../.velite')`로
  픽스처 주입. 실콘텐츠 의존 시 글 추가·발행마다 테스트가 깨진다
- 1순위 보호 대상 (누출 사고 이력): published-only 필터, `getAll*Slugs`의 draft 제외(dev 글 제외)와 `withEmptyPlaceholder`
  (빈 배열 = output:export 빌드 실패), `generate*Metadata(undefined)` → defaultMetadata 폴백
- draft 가드 관련 코드 수정 시 여기에 테스트를 먼저 추가한다

## draft 누출 스모크 (자동 — 2026-07-10 스크립트화)

`scripts/check-draft-leak.mjs`가 `postbuild`로 자동 실행된다 — `npm run build`가
성공해도 누출이 있으면 exit 1로 실패하므로 별도 수동 절차가 필요 없다.

검사 내용 (draft = `posts.status !== 'published'`, `projects.draft === true`):

1. `out/` 전체 텍스트 산출물에 draft의 title/summary 미등장 (HTML escape 변형 포함)
2. draft 주소의 산출물이 아예 없는지 (4번의 경로 검사로 확인. 예전의 `<title>` 404 폴백 검사는 파일이 없어져 지웠다)
3. sitemap.xml / feed.xml에 draft 슬러그 부재
4. draft 주소 아래 파일(`<slug>.html`, `.txt`, `<slug>/`) 부재, draft에만 달린 태그 페이지 부재, 자리표시(`_none`) 산출물 부재 (C9K-437)
5. draft, preview 글만 가리키는 이미지 파일(글 옆 이미지가 복사된 `out/static/`, `public/images/`)과 공개 글이 가리키지 않는 `out/static/` 파일(velite 가 `public/static/` 을 비우지 않아 남는 복사본) 부재. `prune-placeholder.mjs` 가 먼저 지운다 (C9K-416, `asset-leak.mjs`)

단독 실행: `node scripts/check-draft-leak.mjs` (빌드 산출물 필요).
draft 가드 코드(`content.ts`, `[slug]/page.tsx`, `metadata.ts`)를 수정했다면
draft 콘텐츠가 최소 1건 존재하는 상태에서 빌드해 이 검사가 실제로 도는지 확인한다.

## 보류 항목

- **React Testing Library**: 컴포넌트 테스트 수요가 생기면 도입 (현재 대상 0건 — 과설계 방지)
  - 도입할 때 같이 다룰 보류 건: 승인 화면 연속 승인에서 `ReviewScreen` 의 latest ref 가 최신 상태를 읽는지(C9K-452). 렌더 도구 없이는 순수 함수로 뽑아 검증할 수 없어 미뤘다
- **E2E(Playwright)**: Phase 2 동적 기능 도입 전까지 보류
