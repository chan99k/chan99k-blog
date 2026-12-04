@AGENTS.md

# 프로젝트 규칙 (.claude/rules/)

파일 경로에 따라 해당 규칙을 우선 적용한다:

- `src/**` → `frontend.md` (+ 테스트/검증 시 `frontend-testing.md`)
- `content/**` → `content.md` (작성 상세는 `WRITING.md`)
- git 커밋/push → `git.md`
- `workers/**` (면접 워커 — 2026-08-17 배포 완료, 운영 중) → `backend.md`, `backend-testing.md`

## 필수 참조

- **도메인 용어**: `.claude/rules/domain-language.yaml` — 코드·문서·대화에서 용어 일관성 유지
- **구현 현황**: `.claude/rules/prd.yaml` — 기능 구현 여부 판단·갱신은 이 파일 기준
- **스키마 SSOT**: `velite.config.ts` — 콘텐츠 스키마 관련 문서와 충돌 시 velite가 우선

## 로컬 개발

```bash
npm run dev      # 개발 서버 (Velite watch — draft 포함 미리보기)
npm run build    # velite build --strict && next build, 커밋 전 필수 통과
npx eslint .     # lint
```

주의: `git push`는 배포가 아니다 (2026-08-17 전환, ADR-034). 라이브 반영은 명시적으로 친다:

```bash
npm run deploy
```

배포는 워킹트리를 그대로 내보낸다. `npm run deploy`가 빌드 입력의 미커밋 변경을 거부하고,
통과하면 build 와 wrangler deploy 를 잇는다. 상세는 `git.md`.

## Agent skills

### Issue tracker

이슈는 Jira 프로젝트 `C9K` 의 에픽 `C9K-11` 아래에서 관리한다(Atlassian MCP, 쓰기는 사용자 확인 후). See `docs/agents/issue-tracker.md`.

### Triage labels

기본 5개 라벨(`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`)을 그대로 쓴다. See `docs/agents/triage-labels.md`.

### Domain docs

단일 컨텍스트. 도메인 용어는 `.claude/rules/domain-language.yaml`, 결정 기록은 루트 `ADR.md`. See `docs/agents/domain.md`.
