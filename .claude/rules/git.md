# Git 규칙

> 확정: 2026-07-10 (사용자 결정 — main 직커밋 유지)

## 브랜칭 — main 직커밋

- 1인 프로젝트로서 **main 직커밋을 유지**한다 (브랜치/PR 없음)
- 안전장치는 배포 방식과 무관하게 지킨다:
  - `src/**`·`content/**` 변경 커밋은 **로컬 `npm run build` 통과 후** 커밋
  - push 전 draft 상태 점검 — 미완성 콘텐츠가 published로 풀려 있지 않은지
- 실험적 작업(대규모 리팩터링 등)이 필요하면 그때만 임시 브랜치 사용 후 main에 merge

## 배포 트리거 — 전환 중이다 (2026-08-15)

ADR-034로 블로그가 Pages에서 Worker로 옮겨간다. 도메인 전환 전후로 push의 의미가 다르다.

| 시점 | push의 의미 | 배포 방법 |
|------|------------|----------|
| 전환 **전** (현재) | `push = Pages 프로덕션 즉시 배포` | git push (자동) |
| 전환 **후** | push는 배포가 아니다 | `npm run build` → `wrangler deploy -c wrangler.deploy.toml` |

전환 후에는 **커밋과 배포가 분리**된다. 라이브를 바꾸려면 명시적으로 배포해야 하고,
반대로 push만으로는 프로덕션이 바뀌지 않는다. 이 문단은 전환 완료 시 표를 지우고
아래 항목으로 정리한다.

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
- 라이브(blog.chan99k.dev) 반영 확인 시점은 위 표에 따라 다르다 — 전환 전에는 push 직후,
  전환 후에는 `wrangler deploy` 직후

## 훅

- graphify 훅은 이 레포에서 걷어냈다 (`.git/hooks-nograph/`로 이동). 현재 활성 훅은
  `pre-commit` 하나뿐이다 — 커밋 시 그래프 갱신이 돌지 않는 것이 정상이다
