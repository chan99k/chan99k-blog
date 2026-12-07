# 운영 규칙 — 면접 Worker 시크릿 & KV

> backend.md 에서 분리(C9K-125). backend.md 는 `workers/**` 파일을 Read 할 때만 로드되는데,
> 아래 작업은 Bash(wrangler, scripts/*.mjs)만으로 일어나 그 조건에 걸리지 않는다.
> 사고 이력이 있는 규칙이라 paths 없이 항상 로드한다. 배포 절차(Actions 수동 실행, 비상시 로컬 `npm run deploy`)는 `git.md` 가 갖는다.

- 시크릿(API 키, 서명 시드)은 Workers secret/환경변수로만 — 코드·커밋·테스트 픽스처 금지.
  `TOKEN_SIGNING_SECRET` 회전은 발급된 초대 링크를 전멸시킨다. 회수는 운영 화면의 "회수만 하기"(InviteState DO)로 한다
- **`TOKEN_SIGNING_SECRET`은 예외적으로 로컬 사본이 필요하다.** 초대 토큰이 HMAC(대칭키)
  이라 발급자와 검증자가 같은 값을 알아야 하는데, Workers secret은 write-only다.
  워커에만 넣으면 검증은 되고 발급이 막힌다. 생성 시 Keychain
  (`interview-token-signing-secret`)에 함께 저장한다 — 절차는 `infra/terraform/README.md` 8번.
  비대칭키로 바꾸면 이 사본이 필요 없어진다(개인키만 로컬, 공개키만 워커). 발급 경로를
  `/admin` 백오피스로 옮길 때 재검토한다
- **초대 링크의 바뀌는 상태는 초대별 Durable Object `InviteState` 에만 쓴다(ADR-049, C9K-500, C9K-501).** KV 초대 레코드에는
  발급 때 정한 값(회사, 만료, 한도, 열람 등급)만 있고, 발급 뒤 운영 경로(워커, 운영 화면)는 레코드를 다시 쓰지 않는다(예외는 아래 비상 손 회수).
  방문 시각, 동의 시각, 회수, 쓴 턴 수는 DO 의 필드이고 워커의 초대 링크 module(`InviteLinks`) 하나가 읽고 쓴다. 쓰는 쪽이 하나이고 DO 는
  강한 일관성이라 회수와 겹친 쓰기가 회수를 지우는 일(C9K-490)이 없고, 회수 직후 다시 읽어 확인할 필요도 없다.
  C9K-501 이전 레코드에 남은 방문 시각, 동의, `revoked` 는 DO 에 값이 없을 때 대신 읽는다(옮기는 스크립트는 없다).
  쓴 턴 수는 DO 카운트가 정본이고 포기한 턴은 되돌린다. COUNTERS `turn:` 영수증은 더 쓰지 않으며, 남은 키는 쓴 때 건 기한(만료 + 1일)에 사라진다.
  DO 상태는 만료 + 90일에 알람이 지운다. 기한 연장과 열람 등급 변경은 레코드를 고치지 않고 새 링크를 발급한다
- **열람 등급은 발급 때 `scripts/mint-invite.mjs --access portfolio|sensitive` 로 정한다(C9K-503, ADR-049 결정 8).** 기본값은
  `portfolio` 이고 그 밖의 값이나 값 없는 `--access` 는 거부한다. 레코드의 `accessLevel` 이 없거나 모르는 값이면 포트폴리오로 읽는다.
  손 회수로 레코드를 다시 쓸 때도 `accessLevel` 을 지우거나 바꾸지 않는다(읽어 그 위에 얹어 쓰는 규칙 그대로).
  예전 레코드에 남은 `tier` 는 워커가 읽지 않으니 손으로 지울 필요가 없다. 등급으로 글과 근거 자료를 거르지 않는다(C9K-498 결정 2026-12-06: 근거 자료는 공개 자료만, sensitive 는 "공개해도 되는지" 확인을 요청하는 초대의 표시)
- **회수의 공식 경로는 운영 화면(`/write/ops`)의 "회수만 하기" 단추다.** module 의 회수 연산이 DO 에 회수 시각을 남긴다. 회수 풀기는 없다.
  잘못 회수했으면 새 링크를 발급한다
- **운영 화면의 "기록 지우기"는 회수한 뒤 그 링크의 줄과 쓴 턴 수, DRILLS `chat-turn:` 을 지우고 방문 시각과 동의는 남긴다.**
  회수하지 못하면(DO 장애, 503 `INVITE_STATE_UNAVAILABLE`) 아무것도 지우지 않는다. 쓴 턴 수를 0 으로 돌리면 살아 있는 링크가 한도를
  새로 받으므로 회수 없이 지우지 않는다. "초대 레코드까지 지우기"는 처리방침 6번의 삭제 요청용이고, KEYS 레코드를 지운 것을 본 뒤에 DO 상태를
  지운다(거꾸로 하면 레코드가 남았을 때 회수가 사라진다). DO 는 방문 시각, 동의, 줄과 쓴 턴 수를 그 자리에서 지우고, 회수 시각만 5분
  (`ERASE_DELAY_MS`) 남겼다가 알람이 모두 지운다. KV 는 지운 레코드가 다른 곳에서 1분쯤 더 보일 수 있어서, 그사이 예전 쿠키로 온 초대 확인, 동의,
  질문이 빈 상태(쓴 턴 0)를 보고 다시 열리지 않게 하려는 것이다. 그 5분 동안 DO 는 방문과 동의를 적지 않고 턴 세기를 회수로 거절한다.
  화면이 "초대 레코드가 다시 보인다"고 알리면 1분쯤 뒤 한 번 더 지운다(레코드가 이미 없어도 남은 상태를 지운다). 확인 판에서 회사 이름을
  그대로 쳐야 열린다(C9K-471)
- **DO 에 닿지 못하면 채팅(상태, 동의, 질문)은 503 `INVITE_STATE_UNAVAILABLE` 로 막고 초대 확인은 방문 시각 없이 성공한다(ADR-049 결정 7).**
  장애 중의 초대 확인은 KV 레코드만 보므로 운영 화면으로 한 회수를 보지 못한다(쿠키는 받지만 채팅은 막혀 있다)
- **C9K-471 의 닫힘 표시는 C9K-501 에서 걷어 냈다.** 새로 남기지 않고, 쓴 뒤 표시를 읽어 회수를 다시 얹는 동작과 운영 화면의 "회수가 남지 않았다"
  확인도 없다. 그 전에 DO 에 남은 표시(`closed`)는 회수로 읽고, 남긴 때 + 90일에 알람이 지운다
- **`/write*` 와 `/api/admin/*` 앞의 Cloudflare Access 는 소유자가 대시보드에서 건다(ADR-044 결정 6, C9K-471).**
  레포에 Access 리소스가 없다. `/admin` 의 기존 앱에 두 경로를 더하고(새 앱은 AUD 가 달라진다), 세션 24시간,
  소유자 이메일 하나만 허용한다. `/api/chat/*` 를 비롯한 `/api/*` 전체에는 걸지 않는다. Access 세션이 owner 쿠키보다 먼저
  끝나면 화면 요청이 로그인 302 로 실패해 연결 오류로 보이니 새로고침해 다시 로그인한다. 절차와 검증은
  `infra/terraform/README.md` 의 Access 절
- **손 회수(`wrangler kv` 로 KV 레코드에 `revoked: true` 를 얹는 것)는 비상용이다.** 판정은 DO 의 회수와 함께 레코드의 `revoked` 도 읽는다.
  레코드를 쓰는 다른 경로가 없어 덮어쓰기 경쟁은 없지만, 레코드를 다시 쓰므로 아래 셋을 지킨다
  - **읽어 그 위에 얹어 쓴다.** `kv key get` → 편집 → `kv key put` 순서다. 발급 시점 JSON 으로 덮으면 C9K-501 이전 레코드에 남은
    `firstSeenAt`/`lastSeenAt`, 동의가 날아간다(2026-08-17 셀프테스트 초대에서 실제로 유실). DO 에 값이 없을 때 대신 읽는 값이다
  - **기한을 붙인다(`--expiration`).** 초대 레코드는 만료일로부터 90일 뒤에 KV 가 지운다(ADR-045 결정 4, 조각 5). `kv key put` 은 기한을
    함께 쓰지 않으면 기한 없는 값으로 덮어써서 회수한 레코드가 영영 남는다. 값은 `만료 시각 + 90일` 의 epoch 초다
    (`node -e 'console.log(Math.floor((Date.parse(process.argv[1]) + 90*86400000)/1000))' <expiresAt>`).
    발급 스크립트(`scripts/mint-invite.mjs`)가 같은 기한을 건다
  - **다시 읽어 `revoked: true` 가 남았는지 확인한다.** KV 에 갓 쓴 값은 즉시 안 보일 수 있다
  - 손 회수는 DO 에 회수를 남기지 않는다. DO 에 닿을 수 있게 되면 운영 화면의 "회수만 하기"도 눌러 둔다
- **C9K-501 이전 커밋으로 롤백하면 운영 화면으로 한 회수와 동의가 이전 워커에 보이지 않는다.** 이전 워커는 KV 레코드의 `revoked`, `consent` 만
  읽고 DO 의 회수, 동의, 방문 시각 필드를 모른다. 롤백 뒤에는 회수한 초대마다 위 규칙대로 손 회수를 다시 한다. 동의는 다시 받는다
  (초대받은 분에게 동의 판이 다시 뜬다). 쓴 턴 수는 이전 워커가 영수증(COUNTERS `turn:`)과 줄의 used 가운데 큰 쪽으로 보므로 DO 카운트가 그대로 하한이 된다
- **KV에 갓 쓴 키는 즉시 안 보일 수 있다.** 발급 직후 초대 링크가 401을 내는 일이 실제로
  있었다(2026-08-31). 회사에 링크를 주기 전에 시간을 두거나, 발급 직후 실패를 만료·회수로
  오진하지 않는다
- **초대 채팅은 기능 플래그 `CHAT_ENABLED` 로 켠다(기본 꺼짐, 2026-12-04 소유자 결정).** `"true"` 가 아니면
  `/api/chat/ask`, `/api/chat/consent` 는 404 이고 모델을 부르지 않는다(`/api/chat/status` 는 `enabled:false`).
  플래그와 함께 Durable Object 바인딩(`INVITE_STATE`, `CHAT_BUDGET`, 마이그레이션 tag v2 와 v3)이 있어야 열린다(ADR-046).
  `INVITE_STATE` 는 예전 `CHAT_GATE` 다(C9K-500). 급히 끌 때는 `"false"` 로 되돌려 배포한다.
  **켜기 체크리스트(C9K-496, 2026-12-06 소유자 결정).** 배포는 모두 소유자가 한다(Actions 의 `deploy` 워크플로, 비상시
  `terraform apply` 로 `wrangler.deploy.toml` 을 다시 만든 뒤 로컬 `npm run deploy`). 에이전트는 배포하지 않는다
  1. 꺼진 채로 배포한다. DO 마이그레이션 v3, 처리방침과 동의 문구 변경을 `CHAT_ENABLED="false"` 그대로 내보낸다
  2. 켜기 전에 ADR-049 의 확인하지 못한 것 셋을 본다. DO 이름 바꾸기 마이그레이션 v3 이 기존 상태를 넘겼는지, 지금 살아 있는
     초대 링크 수, 기한 없이 남은 옛 KV 레코드다. 살아 있는 링크가 없으면 첫째와 셋째는 위험이 거의 없다고 기록하고 넘어간다
  3. `infra/terraform/templates/wrangler.deploy.toml.tftpl` 의 `[vars] CHAT_ENABLED` 를 `"true"` 로 바꿔 main 에 넣고 배포한다
  4. 새 테스트 초대 하나로 전 과정을 셀프 테스트한다. 동의, 질문, 선택 첨부, 턴 한도까지 쓰기, 회수만 하기, 회수 뒤 401 확인,
     기록 지우기, 운영 화면에 남은 것 확인
  5. 장부를 대조한다. 운영 화면의 이번 달 사용액이 Anthropic 사용량과 크게 어긋나지 않는지 본다. 월 상한 15,000원은 그대로다
  6. 끄기를 연습한다. `"false"` 로 배포해 `/api/chat/ask`, `/api/chat/consent` 가 404 인지 확인한다. 그 사이 비용은 월 상한이 막는다
  7. `"true"` 로 다시 배포하고 그대로 둔다. 빠른 스위치(배포 없이 끄는 장치)는 만들지 않는다
- KV를 다루는 스크립트는 `-c wrangler.deploy.toml`을 붙인다. 기본 설정은 placeholder ID라
  엉뚱한 곳에 쓰고 성공한 것처럼 보인다. **`--remote`를 붙이지 않는다** — wrangler 3의
  kv 명령은 원격이 기본이고 `--local`이 옵트인이며, `--remote`(v4 플래그)를 주면
  yargs가 뒤 인자를 삼켜 실패한다. wrangler를 v4로 올릴 때 이 항목을 다시 본다
- **Actions 배포(ADR-048)도 같은 규칙을 지킨다.** 워크플로는 wrangler 를 직접 부르지 않고 `deploy` 잡에서
  `scripts/deploy.mjs --ci-deploy` 를 거친다. 빌드는 시크릿 없는 `build` 잡이 `--ci-build` 로 하고 `deploy` 잡은 그 artifact 로
  배포만 하므로, Cloudflare 토큰은 배포 스텝의 env 에만 있다(2026-12-06, C9K-493).
  그 안의 `wrangler deploy` 와 `upload-corpus.mjs` 의 kv 명령이 `-c wrangler.deploy.toml` 을 붙이고 `--remote` 를
  붙이지 않는다. CI 의 `wrangler.deploy.toml` 은 `scripts/render-wrangler-config.mjs` 가 terraform 템플릿을 GitHub 변수와
  시크릿으로 채워 만든다. 값이 하나라도 비면 만들지 않으므로 placeholder ID 로 쓰는 일은 없다.
  `deploy.test.mjs`, `deploy-workflow.test.mjs` 가 두 플래그를 검사한다
- **Actions 의 Cloudflare 토큰(`CLOUDFLARE_API_TOKEN`)은 Workers Scripts 편집과 Workers KV Storage 편집만 가진다.**
  초대 회수나 레코드 수정 같은 KV 손작업은 워크플로로 하지 않는다. 위 규칙대로 로컬 `wrangler kv` 나 운영 화면으로 한다.
  토큰을 회전하면 environment `production` 의 시크릿만 바꾼다
