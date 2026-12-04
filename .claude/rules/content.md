---
paths:
  - "content/**"
  - "velite.config.ts"
---

# 콘텐츠 규칙

`content/**` 작업 시 적용. 작성 상세(frontmatter 전체 필드, MDX 문법, 이미지 규칙)는
**`WRITING.md`가 SSOT** — 이 문서는 AI 작업 시 지켜야 할 상위 규칙만 정의한다.

## 스키마 SSOT

- frontmatter 스키마의 SSOT는 **`velite.config.ts`** — WRITING.md·이 문서와 어긋나면
  velite가 맞고, 문서를 고친다
- 빌드는 `velite build --strict` 로 돈다. frontmatter 스키마 오류(타입, 범위 모두)는 문서를 조용히 빼지 않고 빌드를 exit 1 로 멈춘다. velite 0.3.1 은 config 의 `strict: true` 를 무시하므로 CLI 플래그가 유일한 길이다
- 카테고리 허용값은 `velite.config.ts`의 `CATEGORIES`가 정한다. 코드 사본 4곳의 동기화는
  `src/lib/categories-sync.test.ts`가 검사한다
- 파일 위치: `content/posts/{category}/{slug}.md` 또는 `.mdx` (`.md`는 순수 마크다운,
  `.mdx`는 MDX), `content/projects/{slug}.mdx`
- **slug(파일명)는 발행 후 불변** — URL이므로 변경 금지. 오타는 발행 전에만 수정

## draft 워크플로

- 신규 포스트는 `status: draft`로 시작 (스키마 기본값), 프로젝트는 `draft: true`
- draft여도 **push하면 슬러그가 공개적으로 열거 가능**해진다 (본문·메타는 404 처리) —
  슬러그 자체가 스포일러인 글은 발행 직전까지 로컬에만 둔다
- 발행 절차: 퇴고 완료 → `status: published` → `npm run build` 통과 확인 →
  커밋 → push (= 즉시 프로덕션 공개)

## 본문 작성 원칙 (PRD 5.3)

이 블로그는 채용 포트폴리오다. 기술 포스트는:

1. **검토한 대안과 기각 사유**를 반드시 포함한다
2. **측정 가능한 수치**(지연시간, 처리량, 테스트 수)를 반드시 포함한다
3. "이만큼 파본 주니어" 수준의 깊이를 목표로 한다

## AI 보조 경계

- 포스트 본문을 AI가 처음부터 대필하지 않는다 — 사용자 초안·경험 기반으로
  구조 제안, 퇴고, 팩트체크만 보조한다 (채용 담당자가 읽는 글이다)
- placeholder 문구(`[placeholder]`, `작성될 예정`)가 포함된 콘텐츠는
  published/draft 해제 상태로 커밋하지 않는다 — 2026-07 라이브 노출 사고 이력
- **예외 — 시스템 프롬프트(SOUL.md)**: 면접 Worker의 페르소나 파일(`SOUL.md`)은
  발행 콘텐츠가 아니라 설정이다. AI가 초안을 작성한 뒤 사용자가 톤·날카로움·예시
  질문을 조정하는 방식을 허용한다 (대필 금지 비적용). 단, 인젝션 방어 지시를 포함한다.

## FAQ (`content/faq/`)

- 질문 하나에 파일 하나. frontmatter 는 `question`, `scope`(all/project), `project`, `chip`, `order`,
  `status`(기본 draft), `updatedAt`. 본문이 미리 쓴 답이다. 스키마는 `velite.config.ts` 가 SSOT
- **FAQ 의 실제 내용은 소유자가 쓴다.** AI 는 예시를 draft 로만 넣고 발행하지 않는다
- 출처는 본문의 링크다: `[글자](/blog/<slug>#<문단 id 나 섹션 id>)`, `/projects/<slug>#...` 도 같다.
  빌드가 문단 id 로 풀고, 없는 글이나 발행 전 글을 가리키면 `npm run velite` 가 실패한다.
  가리킨 글이 `updatedAt` 보다 나중에 고쳐졌으면 경고한다
- 문단 id 는 `p-<섹션 id>-<순번>` 이다(`src/lib/paragraphs.ts`). 글을 고치면 id 가 밀릴 수 있으므로
  FAQ 를 쓴 뒤 글을 고쳤다면 링크가 아직 같은 문단을 가리키는지 본다
- **FAQ 파일명은 식별자다.** 바꾸면 방문자의 저장된 대화(sessionStorage)와 KV 키가 함께 끊긴다
- 칩으로 내보내려면 `chip: true`. 출처가 아직 없는 질문(대처 방식 두 질문)은 `chip: false` 로 둔다

## 승인된 표현 (`content/expressions/`)

- 면접 답변에서 뽑은 후보 가운데 소유자가 승인 화면(`/interview/review`)에서 승인한 문단 하나에 파일 하나.
  frontmatter 는 `ref`(`{세션 id}:{후보 id}`), `approvedAt`, `status`(기본 draft). 본문이 승인한 문단이다.
  원래 답변과 질문은 파일에 넣지 않는다. 스키마는 `velite.config.ts` 가 SSOT
- **파일은 `node scripts/export-expressions.mjs` 가 만든다(맥, 운영 KV 를 읽기만 한다).** 새 파일은 draft 다.
  소유자가 읽고 `status: published` 로 바꿔 커밋하고 `npm run deploy` 해야 공개 자료가 된다. 철회는 draft 로 내린다
- **파일명(`{세션 id}-{후보 id}.md`)과 `ref` 는 식별자다. 바꾸지 않는다.** 스크립트가 이것으로 이미 옮긴 후보를
  건너뛰고, 조각 5 가 KV 키와 인용 id 로 쓸 수 있다
- **파일을 지워도 스크립트를 다시 돌리면 되살아난다.** KV 의 후보가 여전히 승인 상태라서다. 공개하지 않으려면
  파일을 지우지 말고 `status: draft` 로 둔다. 승인한 후보를 승인 화면에서 버림으로 되돌리는 길은 없다.
  KV 에서도 없애려면 그 면접을 면접 기록에서 지운다(그 세션의 다른 후보와 원문도 함께 지워진다)
- AI 는 예시 표현을 넣지 않는다. 소유자가 한 말을 지어내는 것이 된다
- draft 표현의 본문이 산출물에 실리면 `check-draft-leak.mjs` 가 빌드를 멈춘다(`scripts/expression-leak.mjs`)
