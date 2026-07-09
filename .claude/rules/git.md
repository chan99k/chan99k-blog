# Git 규칙

> 확정: 2026-07-10 (사용자 결정 — main 직커밋 유지)

## 브랜칭 — main 직커밋

- 1인 프로젝트로서 **main 직커밋을 유지**한다 (브랜치/PR 없음)
- 단, `push = Cloudflare Pages 프로덕션 즉시 배포`이므로 아래 안전장치를 지킨다:
  - `src/**`·`content/**` 변경 커밋은 **로컬 `npm run build` 통과 후** 커밋
  - push 전 draft 상태 점검 — 미완성 콘텐츠가 published로 풀려 있지 않은지
- 실험적 작업(대규모 리팩터링 등)이 필요하면 그때만 임시 브랜치 사용 후 main에 merge

## 커밋 메시지

- Conventional Commits 1.0.0 — type 영문(feat/fix/docs/chore/refactor/style),
  subject 한국어, 마침표 없음
- scope는 생략 가능. 사용 시 영문 (`feat(content): ...`, `fix(seo): ...`)
- 한국어 메시지는 Write 도구로 임시 파일 작성 후 `git commit -F <file>` (UTF-8 보장), 커밋 후 파일 삭제
- **Co-Authored-By 금지** (AI 에이전트 서명 불포함)
- 하나의 커밋 = 하나의 논리적 변경. 콘텐츠 커밋과 코드 커밋을 섞지 않는다

## push

- pre-push 훅이 비인터랙티브 push를 차단한다 —
  **사용자 승인을 받은 뒤** `GIT_PUSH_OK=1 git push origin main`으로 실행
- push 직후 라이브(blog.chan99k.dev) 반영 결과를 확인한다 (Cloudflare Pages 자동 빌드)

## 훅

- commit 시 graphify hook이 백그라운드 그래프 갱신을 수행한다 (로그: `~/.cache/graphify-rebuild.log`) — 실패해도 커밋에는 영향 없음
