# Git 규칙

> 2026-07-10 main 직커밋으로 정했다가, 2026-12-01(PR #1)부터 브랜치와 PR로 운영한다.
> 이 문서에는 2026-12-04에 반영했다.

## 브랜칭: 브랜치 + PR, squash 머지

- 변경은 `origin/main`에서 딴 브랜치에서 하고 PR로 main에 넣는다. main에 직접 커밋하거나 push하지 않는다
- 브랜치 이름은 `<type>/<요지>`다(예: `feat/c9k-433-selection-attach`, `fix/tailwind-source-allowlist`).
  Jira 이슈가 있으면 키를 넣는다
- 작업은 별도 worktree에서 한다. 레포 루트 checkout은 여러 세션이 함께 쓰고 남의 미커밋 변경이
  있을 수 있어서 브랜치를 바꾸지 않는다: `git worktree add -b <branch> <path> origin/main`
- 시작 전에 `git fetch origin`. 로컬 main은 뒤처져 있을 수 있다. ADR처럼 번호를 매기는 문서는
  `origin/main`과 열린 PR 브랜치에서 다음 빈 번호를 확인한다(2026-12-04, 34커밋 뒤처진 로컬 main을 보고
  ADR-046을 골랐다가 이미 머지된 ADR-046과 겹쳤다)
- 머지는 squash이고 제목은 PR 제목에 ` (#N)`을 붙인다. 머지는 사용자가 하거나 사용자가 요청할 때만 한다.
  머지된 브랜치와 worktree는 지운다
- 안전장치는 배포 방식과 무관하게 지킨다:
  - `src/**`·`content/**` 변경 커밋은 **로컬 `npm run build` 통과 후** 커밋
  - PR을 올리기 전 draft 상태 점검: 미완성 콘텐츠가 published로 풀려 있지 않은지
- **예외: 저작 어드민(ADR-040, ADR-044)의 글 저장은 도구가 main에 직접 커밋한다 (2026-08-20 결정).**
  설계에 있던 `post/` 접두사 브랜치 + PR 머지 발행은 철회했다. 근거였던 "push = 즉시 배포이므로
  저장이 곧 공개"라는 전제가 아래 전환으로 사라졌다. 미완성 글의 공개는 브랜치가 아니라 velite의
  `status` 기본값 `draft`와 `scripts/check-draft-leak.mjs`가 막는다

## 배포 트리거 — push는 배포가 아니다 (2026-08-17 전환 완료)

`blog.chan99k.dev`는 Pages를 떠나 Worker가 서빙한다(ADR-034). **커밋과 배포가 분리됐다.**
배포는 소유자가 GitHub Actions 에서 실행하거나, 비상시 로컬 `npm run deploy` 로 한다(ADR-048, 2026-12-04).

### 기본: GitHub Actions `deploy` 워크플로 (수동 실행)

```bash
gh workflow run deploy.yml --ref main                         # main 헤드 배포
gh workflow run deploy.yml --ref main -f sha=<main 의 이전 커밋>   # 롤백
gh workflow run deploy.yml --ref main -f corpus_only=true     # CORPUS KV 업로드만 다시
```

- 트리거는 `workflow_dispatch` 하나다. push 와 PR 로는 배포하지 않는다(`scripts/deploy-workflow.test.mjs`)
- 순서: 대상 커밋 확인(`scripts/deploy-target.mjs`, main 의 조상만) -> 빌드(`build` 잡)와 테스트(루트, 워커) ->
  environment `production`(승인자 없음, 아래) -> artifact digest 확인 -> `scripts/render-wrangler-config.mjs` 가 terraform 템플릿으로
  `wrangler.deploy.toml` 생성 -> `node scripts/deploy.mjs --ci-deploy`(미커밋 검사 -> 빌드 산출물과 sha 확인 ->
  `wrangler deploy` -> CORPUS KV 업로드)
- 빌드와 배포는 다른 잡이다(2026-12-06, C9K-493). `build` 잡은 environment 와 시크릿 없이
  `node scripts/deploy.mjs --ci-build`(미커밋 검사 -> `npm run build` -> `.build-sha`)로 빌드하고 `out/`, `.velite`,
  `.build-sha` 를 artifact 로 넘긴다. `deploy` 잡은 artifact 를 받아 sha256 을 `build` 잡이 낸 digest 와 맞추고,
  `.build-sha` 가 resolve 잡의 sha 와 같은지 본 뒤 배포만 한다. `npm run build` 를 다시 하지 않는다.
  `corpus_only` 도 같은 artifact 의 `.velite` 를 쓴다(`--ci-deploy --corpus-only`)
- CI 모드(`--ci-build`, `--ci-deploy`)는 원격 동기 검사만 건너뛴다(대상 커밋 검사가 대신한다). GitHub Actions 밖에서는
  거부한다. 예전 `--ci` 는 없어졌고 거부한다
- 배포는 concurrency 그룹 하나로 겹치지 않고 진행 중인 실행을 취소하지 않는다
- 업로드만 실패하면 같은 sha 로 `corpus_only=true` 를 켜서 다시 실행한다
- environment `production` 에 승인자(required reviewers)가 없다(2026-12-07, ADR-048 개정). 비공개 레포의 무료 플랜이 허용하지 않고,
  쓰기 권한자가 소유자 한 명이라 실행 버튼이 곧 승인이다. 테스트와 빌드가 끝나면 deploy 잡이 바로 돈다
- 빌드 artifact 는 3일 보관한다. deploy 잡이 보관 기간을 넘겨 시작하면 artifact 를 받지 못하므로 워크플로 전체를 다시 실행한다
- 시크릿(`CLOUDFLARE_API_TOKEN`, `OWNER_EMAIL`, `ACCESS_AUD`)과 변수(`CLOUDFLARE_ACCOUNT_ID`, `WORKER_NAME`,
  `KV_*_ID` 5개, `ACCESS_TEAM_DOMAIN`, `ANTHROPIC_BASE_URL`)는 environment `production` 에 소유자가 등록한다.
  선택 변수 `NEXT_PUBLIC_GISCUS_*` 는 `build` 잡이 읽으므로 레포 수준 Variables 에 둔다.
  템플릿에 변수를 더하면 `render-wrangler-config.mjs` 의 `TEMPLATE_INPUTS`, 워크플로의 render 단계, GitHub 변수를 함께 고친다(테스트가 어긋남을 잡는다)
- 에이전트는 워크플로를 실행하지 않는다. 배포는 소유자가 한다

### 비상: 로컬 `npm run deploy`

```bash
npm run deploy         # 가드 -> npm run build -> wrangler deploy -> CORPUS KV 업로드
npm run deploy:check   # 가드만 (빌드, 배포 없음). 원격 동기 검사 포함
```

- `git push`로는 프로덕션이 바뀌지 않는다. Actions 를 쓸 수 없을 때 라이브를 바꾸려면 `npm run deploy`를 명시적으로 친다
- 반대로 로컬 배포는 커밋 없이도 된다. 워킹트리 상태가 그대로 나가므로, 커밋하지 않은 실험이
  라이브에 올라가는 사고가 이 구조의 새 실패 모드다. `npm run deploy`가 빌드 입력(`src/`,
  `content/`, `public/`, `workers/`, 루트의 `velite.config.ts`, `next.config.ts`, `tsconfig.json`,
  `postcss.config.mjs`, `mdx-components.tsx`, `package.json`, `package-lock.json`, 면접관 페르소나로
  올라가는 `SOUL.md`, 그리고 `scripts/` 중 빌드와 배포가 부르는 `deploy.mjs`,
  `prune-placeholder.mjs`, `check-draft-leak.mjs`와 이들이 import 하는 `route-leak.mjs`,
  `faq-leak.mjs`, `expression-leak.mjs`, `scene-leak.mjs`, `asset-leak.mjs`, Actions 배포가 부르는 `deploy-target.mjs`,
  `render-wrangler-config.mjs`)의 미커밋 변경을 거부한다. 가져오기 도구 같은 나머지
  `scripts/`, `*.test.mjs`, eslint·vitest 설정은 산출물을 바꾸지 않아 막지 않는다.
  허용 목록이라 새 파일은 목록에 넣어야 막힌다. `deploy.test.mjs`는 `build`, `deploy`,
  `deploy:check`와 배포 워크플로(`.github/workflows/deploy.yml`)의 `node scripts/…` 호출에서 출발해 `pre`/`post` 훅, `npm run` 간접 호출, 명령에 적힌 스크립트 파일
  (.mjs, .js, .ts 등), 그 파일의 상대 import(from, 부수효과, 동적 import, require)를 따라가
  가드 목록에 없는 파일이 있으면 실패한다. 추적은 위 세 진입 스크립트에 더해 빌드 도구가
  명령에 안 적힌 채 읽는 설정 파일(`velite.config.ts`, `next.config.ts`, `postcss.config.mjs`,
  `mdx-components.tsx`)에서도 출발한다. `npm run --silent X` 같은 플래그 붙은 호출과
  디렉터리 import(`./x` -> `./x/index.ts`)도 따라간다. `npm run -w foo X` 처럼 값을 받는
  플래그를 잘못 읽어 scripts 에 없는 이름이 나오면 조용히 넘기지 않고 테스트가 실패한다.
  이 추적이 따라가는 것: `tsconfig.json` paths 별칭(`@/…`, `@interview-domain/…`)은
  상대 import 처럼 해석해 따라가고, 모든 별칭 대상이 허용 목록 아래인지도 테스트가 따로 본다.
  워커 tsconfig 에 paths 가 생기면 테스트가 실패한다(추적은 루트 tsconfig 만 읽는다).
  tsconfig 에 baseUrl 이나 extends 가 생기면 테스트가 실패한다(해석하지 않는다). 워커 tsconfig 는
  paths 가 비었는지만 보므로 baseUrl 은 허용하고, extends 는 `./tsconfig.json` 하나만 허용한다.
  `.gitignore` 에 걸리는 빌드 입력도 테스트가 `git check-ignore --no-index` 로 잡는다:
  허용 목록 항목과 빌드 추적이 도달한 파일이 무시되면 실패한다(`--ignored` 는 `node_modules`, `.next`,
  `.velite` 같은 산출물 때문에 오탐이라 쓰지 않는다).
  이 추적이 못 보는 것: 별칭이 아닌 패키지 import 가 가리키는 레포 안 파일, 문자열 조립으로 만든 경로,
  셸 스크립트 안의 호출, 파일을 읽기만 하는 데이터(SOUL.md 같은 것은 목록에 직접 넣어야 한다),
  설정 파일을 거치지 않고 `next build` 가 직접 읽는 `src/` 파일이 `src/` 밖으로 나가는 import
  (`src/` 는 접두사로 통째로 막으므로 밖의 파일이 목록에 없으면 놓친다), 디렉터리 접두사 아래에
  새로 만든 `.gitignore` 대상 파일(`src/` 안의 무시되는 새 파일은 목록에도 추적에도 안 잡힌다.
  빌드 입력은 `.gitignore` 에 넣지 않는다). `predeploy` 훅은 npm 이 가드보다 먼저 실행해 가드가
  보호할 수 없으므로 테스트가 존재 자체를 실패로 잡는다. 거부되면 커밋하거나 되돌린다.
  가드 로직은 `scripts/deploy.mjs`, 테스트는 `scripts/deploy.test.mjs`
- 가드는 `git fetch origin main` 뒤 HEAD 와 `origin/main` 을 비교해 뒤처짐, 갈라짐, 로컬이 앞섬(push 안 한 커밋),
  fetch 실패에서 멈춘다(C9K-462, 2026-12-03 에 30커밋 뒤처진 채 배포한 사고). 뒤처졌으면
  `git pull --ff-only origin main`. 의도적으로 다른 커밋을 내보낼 때만 `npm run deploy -- --allow-unsynced`
  (경고가 출력에 남는다)
- `npm run deploy`와 워크플로는 배포 뒤에 CORPUS KV 업로드까지 이어서 실행한다(ADR-045 결정 2).
  발행된 글만 올리고 나머지 `posts:` 키는 지운다. 채팅의 공개 자료(`public:` 접두사, 조각 5)는 빌드(velite prepare 의
  `buildPublicCorpus`)가 발행된 것만 담아 `.velite/public-corpus.json` 으로 내고, 업로드는 그 키를 쓰고 남은 `public:` 키를 지우기만 한다.
  항상 붙는 묶음이 상한(약 2만 토큰)을 넘으면 빌드(`build` 잡, 로컬 `npm run build`)가 멈춘다. 예전에는 업로드를 따로 실행해야 해서
  draft로 내린 글이 면접관 자료에 남는 일이 있었다(C9K-264, 2026-12-01에 2편 확인)
- 업로드만 실패하면 페이지는 이미 라이브에 나가 있고 근거 자료는 이전 상태다. 워크플로에서는 같은 sha 로
  `corpus_only=true` 를 켜서, 로컬에서는 안내문이 출력하는 명령(`cd workers/interview && node scripts/upload-corpus.mjs`)으로
  업로드만 다시 실행한다
- 테스트는 GitHub Actions(`.github/workflows/test.yml`)에서 push(main)와 PR 마다 돈다(문서만 바뀐 push 와 PR 은 건너뛴다).
  `test.yml` 은 배포를 막지 않는다. 워크플로 배포는 같은 테스트를 배포 직전에 다시 돌리고 실패하면 멈춘다.
  로컬 비상 배포 전에는 배포할 커밋(HEAD)이 push 되어 체크가 초록인지 본다. HEAD 에 실행이 없으면
  (문서만 바뀐 push) 그 앞의 마지막 실행을 본다. `next build` 와 `check-draft-leak` 은 `test.yml` 범위 밖이다. 배포 워크플로는 `npm run build` 로 둘 다 돌리고, 로컬 비상 배포와 커밋 전 검사에서는 로컬 `npm run build` 책임이다
- 롤백은 워크플로에 main 의 이전 커밋 sha 를 넣어 배포한다. 다만 빌드와 배포를 나눈 C9K-504 가 main 에 들어오기 전
  커밋은 `deploy.mjs` 가 `--ci-build` 를 몰라 실패한다(배포 워크플로 이전 커밋은 렌더링 스크립트도 없다). 그보다 오래된
  상태는 로컬 `npm run deploy -- --allow-unsynced` 로 되돌린다
- C9K-500(마이그레이션 v3, `ChatKeyGate` 를 `InviteState` 로 rename) 이전 커밋으로 되돌리려면 sha 롤백이 아니라 v4 로 반대 방향
  `renamed_classes` 를 더한 새 커밋을 배포한다. 이미 적용된 v3 를 모르는 옛 설정으로는 되돌릴 수 없다
- C9K-501(초대 링크 module) 이전 커밋으로 롤백하면 운영 화면으로 한 회수와 동의가 이전 워커에 보이지 않는다(이전 워커는 KV 레코드만 읽는다).
  롤백 뒤에는 회수한 초대마다 손 회수를 다시 한다(절차는 ops.md). 동의는 초대받은 분에게 다시 받는다
- Pages 프로젝트(`chan99k-blog`)는 남겨둔다. 도메인을 되돌리는 것이 Worker 자체를 피하는 마지막 롤백 경로다

## 커밋 메시지

- Conventional Commits 1.0.0 — type 영문(feat/fix/docs/chore/refactor/style),
  subject 한국어, 마침표 없음
- scope는 생략 가능. 사용 시 영문 (`feat(content): ...`, `fix(seo): ...`)
- 한국어 메시지는 Write 도구로 임시 파일 작성 후 `git commit -F <file>` (UTF-8 보장), 커밋 후 파일 삭제
- **Co-Authored-By 금지** (AI 에이전트 서명 불포함)
- 하나의 커밋 = 하나의 논리적 변경. 콘텐츠 커밋과 코드 커밋을 섞지 않는다

## push

- **사용자 승인을 받은 뒤** `git push -u origin <branch>`로 실행한다. main으로는 push하지 않는다
- 라이브(blog.chan99k.dev) 반영은 배포(워크플로의 deploy 잡 또는 로컬 `wrangler deploy`) 직후에 확인한다

## 훅

- graphify 훅은 이 레포에서 걷어냈다 (`.git/hooks-nograph/`로 이동). 현재 활성 훅은
  `pre-commit` 하나뿐이다 — 커밋 시 그래프 갱신이 돌지 않는 것이 정상이다.
  pre-push 훅은 없다. push 승인은 훅이 아니라 위 규칙으로 지킨다
