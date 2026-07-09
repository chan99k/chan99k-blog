@AGENTS.md

# 프로젝트 규칙 (.claude/rules/)

파일 경로에 따라 해당 규칙을 우선 적용한다:

- `src/**` → `frontend.md` (+ 테스트/검증 시 `frontend-testing.md`)
- `content/**` → `content.md` (작성 상세는 `WRITING.md`)
- git 커밋/push → `git.md`
- Phase 2 백엔드(Workers/AI 면접) 착수 시 → `backend.md`, `backend-testing.md`

## 필수 참조

- **도메인 용어**: `.claude/rules/domain-language.yaml` — 코드·문서·대화에서 용어 일관성 유지
- **구현 현황**: `.claude/rules/prd.yaml` — 기능 구현 여부 판단·갱신은 이 파일 기준
- **스키마 SSOT**: `velite.config.ts` — 콘텐츠 스키마 관련 문서와 충돌 시 velite가 우선

## 로컬 개발

```bash
npm run dev      # 개발 서버 (Velite watch — draft 포함 미리보기)
npm run build    # velite build && next build — 커밋 전 필수 통과
npx eslint .     # lint
```

주의: `git push` = Cloudflare Pages 프로덕션 즉시 배포.
