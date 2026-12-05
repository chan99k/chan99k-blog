# 운영 규칙 — 면접 Worker 시크릿 & KV

> backend.md 에서 분리(C9K-125). backend.md 는 `workers/**` 파일을 Read 할 때만 로드되는데,
> 아래 작업은 Bash(wrangler, scripts/*.mjs)만으로 일어나 그 조건에 걸리지 않는다.
> 사고 이력이 있는 규칙이라 paths 없이 항상 로드한다. 배포 절차(Actions 수동 실행, 비상시 로컬 `npm run deploy`)는 `git.md` 가 갖는다.

- 시크릿(API 키, 서명 시드)은 Workers secret/환경변수로만 — 코드·커밋·테스트 픽스처 금지.
  `TOKEN_SIGNING_SECRET` 회전은 발급된 초대 링크를 전멸시킨다. 회수는 KV `revoked`로
- **`TOKEN_SIGNING_SECRET`은 예외적으로 로컬 사본이 필요하다.** 초대 토큰이 HMAC(대칭키)
  이라 발급자와 검증자가 같은 값을 알아야 하는데, Workers secret은 write-only다.
  워커에만 넣으면 검증은 되고 발급이 막힌다. 생성 시 Keychain
  (`interview-token-signing-secret`)에 함께 저장한다 — 절차는 `infra/terraform/README.md` 8번.
  비대칭키로 바꾸면 이 사본이 필요 없어진다(개인키만 로컬, 공개키만 워커). 발급 경로를
  `/admin` 백오피스로 옮길 때 재검토한다
- **초대 회수는 KV에서 레코드를 읽어 그 위에 `revoked: true`를 얹는다.** 발급 시점
  JSON에 얹어 덮어쓰면 워커가 그사이 기록한 `firstSeenAt`/`lastSeenAt`이 날아간다
  (2026-08-17 셀프테스트 초대에서 실제로 유실). 회수는 `kv key get` → 편집 → `kv key put`
  순서다. 회사 초대에서 이러면 방문 추적을 잃는다
- **초대 레코드를 손으로 다시 쓸 때는 기한을 붙인다(`--expiration`).** 초대 레코드는 만료일로부터 90일 뒤에
  KV 가 지운다(ADR-045 결정 4, 조각 5). `kv key put` 은 기한을 함께 쓰지 않으면 기한 없는 값으로 덮어써서
  회수한 레코드가 영영 남는다. 값은 `만료 시각 + 90일` 의 epoch 초다
  (`node -e 'console.log(Math.floor((Date.parse(process.argv[1]) + 90*86400000)/1000))' <expiresAt>`).
  워커가 레코드를 다시 쓸 때(방문 기록, 채팅 동의)는 `KvKeyStore` 가 같은 기한을 건다
- **회수 직후에 다시 읽어 `revoked: true` 가 남았는지 확인한다.** 채팅 동의(`/api/chat/consent`)와 초대 확인도
  레코드를 읽어 얹어 쓰므로, 회수와 거의 같은 순간에 들어온 요청이 회수 전 레코드로 덮어쓸 수 있다
  (KV 에 조건부 쓰기가 없다). 사라졌으면 회수를 한 번 더 한다
- **운영 화면(`/write/ops`, C9K-434)의 "기록 지우기"는 위 회수 규칙을 그대로 따른다.** 레코드를 읽어 `revoked: true` 를
  얹고(`KvKeyStore.save` 가 만료 + 90일 기한을 건다), 그 링크의 DRILLS `chat-turn:`, COUNTERS `turn:`, `InviteState` 의 줄 상태를
  지운 뒤 다시 읽어 회수가 남았는지 본다. 집계를 지우면 쓴 질문 수가 0 으로 돌아가므로 회수 없이 지우지 않는다.
  "초대 레코드까지 지우기"는 처리방침 6번의 삭제 요청용이고 KEYS 레코드도 지운다. 손으로 `wrangler kv` 를 칠 일이 줄지만,
  화면이 "회수가 남지 않았다"고 알리면 한 번 더 지운다. "초대 레코드까지 지우기"는 확인 판에서 회사 이름을 그대로 쳐야 열린다(C9K-471)
- **`/write*` 와 `/api/admin/*` 앞의 Cloudflare Access 는 소유자가 대시보드에서 건다(ADR-044 결정 6, C9K-471).**
  레포에 Access 리소스가 없다. `/admin` 의 기존 앱에 두 경로를 더하고(새 앱은 AUD 가 달라진다), 세션 24시간,
  소유자 이메일 하나만 허용한다. `/api/chat/*` 를 비롯한 `/api/*` 전체에는 걸지 않는다. Access 세션이 owner 쿠키보다 먼저
  끝나면 화면 요청이 로그인 302 로 실패해 연결 오류로 보이니 새로고침해 다시 로그인한다. 절차와 검증은
  `infra/terraform/README.md` 의 Access 절
- **ADR-049(초대 링크 애그리거트, 2026-12-05)가 아래 닫힘 표시 항목들을 대체한다. C9K-500, C9K-501 구현 뒤 적용한다.**
  구현 뒤에는 KV 초대 레코드에 발급 때 정한 값(회사, 만료, 한도, 열람 등급)만 있고 발급 뒤 운영 경로(워커, 운영 화면)는 다시 쓰지 않는다(예외는 비상 손 회수). 방문 시각,
  동의 시각, 회수, 쓴 턴 수는 초대별 DO `InviteState`(예전 `ChatKeyGate`, C9K-500 에서 rename 하고 필드를 만들었다)의 필드다. 회수의 공식 경로는 운영 화면의
  단추(module 의 "회수만" 연산)이고 회수 풀기는 없다. "기록 지우기"는 방문 시각을 남기고, "초대 레코드까지 지우기"는 KV 레코드와
  DO 상태를 모두 지운다. COUNTERS `turn:` 영수증은 걷어 내고 쓴 턴 수는 DO 카운트가 정본이다. DO 상태는 만료 + 90일에 알람이 지운다.
  닫힘 표시, 쓴 뒤 표시를 읽어 회수를 다시 얹는 동작, 운영 화면의 "회수가 남지 않았다" 확인은 이때 걷어 낸다.
  구현 전까지는 이 항목 아래의 지금 규칙을 그대로 지킨다
- **운영 화면의 지우기는 회수 전에 닫힘 표시를 남긴다(C9K-471, ADR-046 개정. C9K-500, C9K-501 구현 전까지).** 초대 링크의 `InviteState` DO(예전 `ChatKeyGate`)에 종류
  (`revoked`, "초대 레코드까지 지우기"는 `removed`)와 시각을 남기고 90일 뒤 지운다. 초대 확인과 채팅 동의는 레코드를 쓴 뒤 이 표시를
  읽어 회수를 다시 얹거나 레코드를 다시 지운다. 그래서 회수와 겹친 쓰기가 레코드를 되살리지 않는다. DO 를 읽거나 쓰지 못하면 표시 없이
  예전 KV 동작으로 돌아가므로 위의 "다시 읽어 확인"은 그대로 한다
- **손 회수(`wrangler kv`)는 비상용이다.** 구현 전에는 표시를 남기지 않아 이 보호 밖이다.
  구현 뒤에는 레코드를 쓰는 다른 경로가 없어 덮어쓰기 경쟁이 사라지고, 판정은 DO 의 회수와 함께 KV 레코드의 `revoked` 도 읽는다.
  그래도 레코드를 다시 쓰므로 위의 "읽어 얹어 쓰기", `--expiration`, "다시 읽어 확인" 규칙은 손 회수에 그대로 적용한다.
  구현 전 규칙: 손으로 회수했으면 위 규칙대로 다시 읽어 확인한다. 반대로 운영 화면으로
  지운 링크는 표시가 남은 90일 동안 손으로 회수를 풀 수 없다(`revoked` 를 지워도 다음 방문이나 동의가 다시 회수한다)
- **KV에 갓 쓴 키는 즉시 안 보일 수 있다.** 발급 직후 초대 링크가 401을 내는 일이 실제로
  있었다(2026-08-31). 회사에 링크를 주기 전에 시간을 두거나, 발급 직후 실패를 만료·회수로
  오진하지 않는다
- **초대 채팅은 기능 플래그 `CHAT_ENABLED` 로 켠다(기본 꺼짐, 2026-12-04 소유자 결정).** `"true"` 가 아니면
  `/api/chat/ask`, `/api/chat/consent` 는 404 이고 모델을 부르지 않는다(`/api/chat/status` 는 `enabled:false`).
  켜는 순서: 화면(동의 판)과 처리방침이 배포된 뒤, `infra/terraform/templates/wrangler.deploy.toml.tftpl` 의
  `[vars] CHAT_ENABLED` 를 `"true"` 로 바꿔 main 에 넣고 배포한다. 배포는 소유자가 Actions 의 `deploy` 워크플로로
  하거나(템플릿을 그대로 렌더링하므로 terraform 이 필요 없다), 비상시 `terraform apply` 로 `wrangler.deploy.toml` 을
  다시 만든 뒤 로컬 `npm run deploy`. 급히 끌 때는 같은 값을 `"false"` 로 되돌려 배포한다. 플래그와 함께 Durable Object 바인딩
  (`INVITE_STATE`, `CHAT_BUDGET`, 마이그레이션 tag v2 와 v3)이 있어야 열린다(ADR-046). `INVITE_STATE` 는 예전 `CHAT_GATE` 다(C9K-500)
- KV를 다루는 스크립트는 `-c wrangler.deploy.toml`을 붙인다. 기본 설정은 placeholder ID라
  엉뚱한 곳에 쓰고 성공한 것처럼 보인다. **`--remote`를 붙이지 않는다** — wrangler 3의
  kv 명령은 원격이 기본이고 `--local`이 옵트인이며, `--remote`(v4 플래그)를 주면
  yargs가 뒤 인자를 삼켜 실패한다. wrangler를 v4로 올릴 때 이 항목을 다시 본다
- **Actions 배포(ADR-048)도 같은 규칙을 지킨다.** 워크플로는 wrangler 를 직접 부르지 않고 `scripts/deploy.mjs --ci` 를
  거친다. 그 안의 `wrangler deploy` 와 `upload-corpus.mjs` 의 kv 명령이 `-c wrangler.deploy.toml` 을 붙이고 `--remote` 를
  붙이지 않는다. CI 의 `wrangler.deploy.toml` 은 `scripts/render-wrangler-config.mjs` 가 terraform 템플릿을 GitHub 변수와
  시크릿으로 채워 만든다. 값이 하나라도 비면 만들지 않으므로 placeholder ID 로 쓰는 일은 없다.
  `deploy.test.mjs`, `deploy-workflow.test.mjs` 가 두 플래그를 검사한다
- **Actions 의 Cloudflare 토큰(`CLOUDFLARE_API_TOKEN`)은 Workers Scripts 편집과 Workers KV Storage 편집만 가진다.**
  초대 회수나 레코드 수정 같은 KV 손작업은 워크플로로 하지 않는다. 위 규칙대로 로컬 `wrangler kv` 나 운영 화면으로 한다.
  토큰을 회전하면 environment `production` 의 시크릿만 바꾼다
