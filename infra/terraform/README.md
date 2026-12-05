# interview-worker 인프라 (Terraform)

인프라=Terraform / 코드배포=wrangler. 설계: docs/superpowers/specs/2026-07-28-terraform-wrangler-split-design.md

state는 **GCS**에, 리소스는 **Cloudflare**에 있다. 어색해 보이지만 이유가 있다 —
R2를 state 저장소로 쓰면 S3 호환 액세스 키를 발급·보관해야 하고 그 버킷을 만들 부트스트랩
구성이 하나 더 붙는다. GCS backend는 ADC로 인증해 관리할 키가 없고, 버킷은 gcloud 한 줄이다.
state 저장소는 벤더 종속 판단(ADR-028)의 대상이 아니다 — 언제든 옮길 수 있고
(`terraform init -migrate-state`), 서비스 자체는 Cloudflare에만 있다.

이 워커 하나가 블로그 정적 산출물(`out/`)과 면접 API(`/api/*`)를 같은 오리진에서 서빙한다.
따라서 이 구성이 소유하는 호스트네임은 `blog.chan99k.dev` 하나이며, 사이트 전체가 여기 걸린다.

## 최초 셋업 순서

**apply를 두 번 나눠 친다.** 첫 apply는 커스텀 도메인을 제외하고(`-target`), 워커가
배포·설정까지 끝난 뒤 두 번째 apply에서 도메인을 붙인다. 커스텀 도메인 리소스는
① `interview-worker` 스크립트가 이미 존재하고 ② 호스트네임이 비어 있을 것을 전제하는데,
최초 셋업 시점에는 워커가 없고 `blog.chan99k.dev`는 Pages가 쥐고 있기 때문이다.

도메인 전환(10번)부터 실사용자에게 영향이 간다. 그 앞까지는 언제든 중단할 수 있다.

1. state 버킷 생성 (최초 1회) — GCS다. Cloudflare 리소스가 아니라 TF state 저장소다

   ```bash
   gcloud storage buckets create gs://<버킷명> --location=asia-northeast3 --uniform-bucket-level-access
   gcloud storage buckets update gs://<버킷명> --versioning   # state 실수 복구용
   gcloud storage buckets add-iam-policy-binding gs://<버킷명> \
     --member=user:<이메일> --role=roles/storage.objectAdmin
   ```

   IAM 바인딩을 빼먹으면 `init`은 성공하고 `plan`이 403으로 죽는다. 버킷을 만든
   계정이라도 프로젝트 basic role만으로는 객체 접근이 안 될 수 있다. state는 매
   apply마다 덮어써지므로 read 전용 역할로는 부족하다.

2. `cp backend.hcl.example backend.hcl` 후 버킷명 기입 (gitignore),
   `cp terraform.tfvars.example terraform.tfvars` 후 account_id·zone_id 기입 (gitignore)
3. 인증 — 관리할 액세스 키 파일이 없다

   ```bash
   gcloud auth application-default login   # GCS backend
   ```

   Cloudflare 토큰은 레포에 두지 않는다. macOS Keychain에 넣고 꺼내 쓴다:

   ```bash
   security add-generic-password -a "$USER" -s cf-token-chan99k-blog -w   # 값은 대화형 입력
   export CLOUDFLARE_API_TOKEN=$(security find-generic-password -a "$USER" -s cf-token-chan99k-blog -w)
   ```

   `gcloud auth login`(CLI)과 `application-default login`(ADC)은 별개 자격이다.
   서로 다른 계정으로 로그인돼 있으면 버킷은 만들어지는데 TF만 403이 난다.

   토큰 스코프: Account `Workers KV Storage:Edit` · `Workers Scripts:Edit`,
   Zone(chan99k.dev) `Zone:Read` · `DNS:Edit`.
   Global API Key를 쓰지 않는다. 이 토큰은 Terraform 전용이며 `wrangler deploy`는
   OAuth 로그인을 쓰므로 필요 없다.

4. `terraform -chdir=infra/terraform init -backend-config=backend.hcl`
5. `terraform -chdir=infra/terraform plan` — **생성 목록을 눈으로 읽는다.**
   custom domain의 hostname이 `blog.chan99k.dev`인지, destroy가 0인지 확인한다
6. **1차 apply — 도메인 제외**

   ```bash
   terraform -chdir=infra/terraform apply \
     -target=cloudflare_workers_kv_namespace.this \
     -target=local_file.wrangler_deploy
   ```

   KV×4와 `wrangler.deploy.toml`(실 KV ID가 박힌)만 만든다. 라이브는 그대로 Pages다
7. 빌드·배포: 레포 루트에서 `npm run build` → `cd workers/interview` →
   `npx wrangler deploy -c wrangler.deploy.toml`.
   이 시점의 워커는 `*.workers.dev`로만 뜨고 blog.chan99k.dev와 무관하다
8. 시크릿 주입. **배포 이후**에 한다 — 워커가 없는 상태로 secret put을 하면
   워커를 새로 만들지 묻는 프롬프트가 뜬다. 시크릿은 재배포 없이 즉시 반영된다

   `TOKEN_SIGNING_SECRET`은 **생성과 동시에 로컬에도 보관한다.** Workers secret은
   write-only여서 다시 읽을 수 없는데, 초대 발급(`mint-invite.mjs`)이 워커와 **같은
   값으로 HMAC 서명**해야 하기 때문이다. 파이프로 흘려보내면 발급 자체가 불가능해진다
   (2026-08-17 실제로 이렇게 잃고 재발급했다 — 초대 0건 시점이라 무료로 끝났다).

   ```bash
   SECRET=$(openssl rand -base64 32)
   security add-generic-password -a "$USER" -s interview-token-signing-secret -w "$SECRET"
   printf '%s' "$SECRET" | npx wrangler secret put TOKEN_SIGNING_SECRET -c wrangler.deploy.toml
   unset SECRET
   ```

   `ANTHROPIC_API_KEY`도 **어디에 무엇이 들었는지 대조할 수 있어야 한다.** 발급처
   (console.anthropic.com)에서 다시 받을 수는 있지만, 워커 쪽 값은 write-only라
   "지금 들어 있는 게 그 키인가"를 확인할 방법이 없다. 2026-08-17에 무효한 키가
   들어간 채로 배포됐고, 그 사실이 다른 장애(ADR-038의 403)에 가려 진단이 하루 늦었다.
   Anthropic 콘솔의 키 이름과 여기 넣은 키를 일치시켜 두고, 의심되면 재주입한다.

   ```bash
   npx wrangler secret put ANTHROPIC_API_KEY -c wrangler.deploy.toml
   ```
9. CORPUS 업로드: `node scripts/upload-corpus.mjs`
   확인: `npx wrangler kv key list -c wrangler.deploy.toml --binding CORPUS`
10. **도메인 전환** — 여기서부터 라이브가 바뀐다. Cloudflare 대시보드에서 Pages의
    `blog.chan99k.dev` custom domain을 해제한다(호스트네임을 Pages와 Workers가 동시에
    가질 수 없다). Pages 프로젝트 자체는 남긴다 — 도메인을 되돌리는 것이 유일한 롤백 경로다
11. **2차 apply — 전체**: `terraform -chdir=infra/terraform apply`.
    남은 `cloudflare_workers_custom_domain.blog`가 붙으면서 전환이 완료된다.
    `-target`을 쓴 state는 부분 적용 상태이므로 이 전체 apply를 반드시 친다
12. Access 앱 생성 → AUD 회수 → 재적용·재배포 (아래 절 참조)
13. 검증 (아래 절)

## Cloudflare Access: 경로에만 건다 (/admin, /interview, /write)

self-hosted 애플리케이션을 **hostname + path**(`blog.chan99k.dev/admin`)로 만든다.

**Worker 단위 Access를 쓰지 않는다.** 워커에 직접 정책을 붙이면 연결된 모든 도메인과
프리뷰 URL이 함께 잠기고, 채용 담당자가 랜딩 페이지 대신 로그인 화면을 본다.
`src/interfaces/http/routes/admin.ts` 주석이 경고하는 사고가 정확히 이것이다.

앱 생성 후 AUD 태그를 `terraform.tfvars`의 `access_aud`에 넣고 `apply` → `wrangler deploy`를
다시 한다. AUD가 placeholder인 동안 `/admin`은 401이므로 2단 배포는 불가피하다.

면접이 `/interview` 로 옮겨 가면서(ADR-045 결정 1, C9K-426) **같은 앱의 적용 경로에
`blog.chan99k.dev/interview*` 를 더한다.** 앱을 새로 만들지 않는다. AUD 가 달라지면 워커가
JWT 를 거부한다. 이 경로를 더하기 전에도 면접 API(`/api/admin/interview/*`)는 owner 쿠키
없이는 답하지 않으므로, 순서는 배포 먼저, 경로 추가 나중이어도 된다. `/api/chat/*` 를 비롯한 `/api/*` 전체에는 걸지 않는다.
`/api/admin/*` 는 넣는다(아래 `/write*` 절, 2026-12-04 소유자 결정).

### `/write*` 와 `/api/admin/*` 를 같은 앱에 더한다 (ADR-044 결정 6, C9K-471)

소유자가 Cloudflare 대시보드에서 한다. 레포에는 Access 리소스가 없다(terraform 은 AUD 값만 받아
`wrangler.deploy.toml` 에 넣는다). 경로만 더하면 AUD 가 그대로라 terraform 과 배포를 다시 할 필요가 없다.

1. Zero Trust 의 Access, Applications 에서 `/admin` 을 건 기존 self-hosted 앱을 연다. **앱을 새로 만들지 않는다.**
   새 앱은 AUD 가 달라서, 그 앱이 `/admin` 을 덮게 되면 워커가 JWT 를 거부한다
2. 적용 경로(destination)에 `blog.chan99k.dev/write*` 와 `blog.chan99k.dev/api/admin/*` 를 더한다.
   `/write`, `/write/ops` 와 그 아래, 운영 API 와 글 API, 면접 API 가 함께 막힌다.
   `write` 로 시작하는 다른 공개 경로는 지금 없다(`src/app` 의 최상위 경로를 바꿀 때 다시 본다)
3. 세션 시간(Session Duration)은 24시간. 워커가 `/admin` 에서 주는 owner 쿠키의 수명(`OWNER_TOKEN_TTL_SEC`, 86400초)과 같다
4. 정책은 Allow 하나, Include 는 Emails 에 소유자 이메일 하나(워커 변수 `OWNER_EMAIL` 과 같은 값)만 둔다.
   이메일 도메인, 그룹, Everyone 규칙은 쓰지 않는다. 정책이 넓어져도 워커가 `/admin` 에서 `OWNER_EMAIL` 로 한 번 더 좁힌다
5. `/api/admin/*` 를 넣는 까닭과 대가(2026-12-04 소유자 결정)
   - owner 쿠키(`trial_token`)가 새어도 Access 세션 없이는 운영 API, 글 API, 면접 API 에 닿지 않는다.
     레포의 스크립트와 Actions 는 `/api/admin/*` 를 부르지 않으므로 막히는 자동화는 없다
   - Access 세션이 owner 쿠키보다 먼저 끝나면 화면의 요청이 `cloudflareaccess.com` 로그인으로 302 를 받아
     교차 출처라 실패하고, 화면에는 로그인 안내 대신 연결 오류가 뜬다. 두 수명이 모두 24시간이지만 시작 시각이 달라
     어긋날 수 있다. **이때는 페이지를 새로고침해 Access 로 다시 로그인한다**(`/write*` 와 `/interview*` 는 Access 가
     로그인 화면으로 보낸다). owner 쿠키도 끝났으면 화면이 `/admin` 로그인 안내를 띄운다
   - `/api/chat/*` 를 비롯한 `/api/*` 전체에는 걸지 않는다. 초대받은 사람의 채팅이 로그인 화면에 막힌다

워커의 소유자 확인은 Access 를 더해도 그대로다. `authenticateOwner` 는 `/admin` 에서만 `Cf-Access-Jwt-Assertion` 을
읽어 서명, aud, 만료를 검증하고 이메일을 `OWNER_EMAIL` 과 비교한다. `/write/ops` 의 API 는 JWT 를 보지 않고
`trial_token` 쿠키와 KEYS 레코드로 owner 를 확인하며, Access 가 함께 보내는 `CF_Authorization` 쿠키는 이름이 달라 섞이지 않는다.
`/write*` 는 정적 자산이라 워커를 거치지 않지만 Access 는 워커와 자산 앞에서 걸리므로 막힌다.

## 검증 (시크릿 창 = 미인증 브라우저)

```
GET  https://blog.chan99k.dev/              → 200, 첫 화면 (로그인 화면이 아니다)
GET  https://blog.chan99k.dev/blog/<발행글>  → 200
GET  https://blog.chan99k.dev/없는경로       → 404 (out/404.html)
GET  https://blog.chan99k.dev/health        → {"ok":true}
GET  https://blog.chan99k.dev/api/없는것     → 404 JSON (HTML이면 라우팅이 틀린 것)
GET  https://blog.chan99k.dev/admin         → cloudflareaccess.com 로그인으로 302
GET  https://blog.chan99k.dev/interview     → cloudflareaccess.com 로그인으로 302 (경로를 더한 뒤)
GET  https://blog.chan99k.dev/write         → cloudflareaccess.com 로그인으로 302 (경로를 더한 뒤)
GET  https://blog.chan99k.dev/write/ops     → cloudflareaccess.com 로그인으로 302 (경로를 더한 뒤)
GET  https://blog.chan99k.dev/api/chat/status (쿠키 없음) → 401 JSON (로그인 화면이면 /api 에 Access 가 걸린 것)
GET  https://blog.chan99k.dev/today         → /interview 로 302
POST /api/admin/interview/sessions (쿠키 없음) → cloudflareaccess.com 로그인으로 302 (/api/admin/* 를 더한 뒤, 그 전에는 401)
GET  https://blog.chan99k.dev/api/admin/ops/summary → cloudflareaccess.com 로그인으로 302 (/api/admin/* 를 더한 뒤)
POST /api/interview/sessions                → 404 (없앤 경로)
```

`/`가 열리면서 `/admin`, `/interview`, `/write`, `/api/admin` 만 막히는지가 핵심이다. `/` 까지 막히면 Access를 도메인이나 워커 단위로
건 것이므로 즉시 되돌린다.

마지막으로 두 가지를 1회씩 돈다. 초대 링크: `scripts/mint-invite.mjs`로 발급(열람 등급은 `--access portfolio|sensitive`, 기본 portfolio) → KV 등록 →
`/?invite=`로 진입 → 안내가 보이고 운영 화면(`/write/ops`)에 방문 시각이 찍히는지(C9K-501 뒤로 방문 시각은 KV 레코드가 아니라 초대 링크 상태에 있어 `scripts/list-invites.mjs` 에는 보이지 않는다).
초대 링크는 면접을 열지 않으므로(ADR-045 결정 1) 사용턴은 늘지 않는다. 면접: owner 로
`/interview`에 들어가 실제 한 턴을 주고받는다. Claude 스트리밍 정상 경로는 여기서 실측된다.

## 경계

- 시크릿은 TF 미관리(v5에서 secret 리소스 삭제) — wrangler secret put 전담
- wrangler.toml(커밋)=테스트/로컬dev, wrangler.deploy.toml(TF생성)=배포.
  KV를 다루는 스크립트는 반드시 `-c wrangler.deploy.toml`을 붙인다
  (wrangler 3의 kv 명령은 원격이 기본 — `--remote`는 v4 플래그라 붙이면 실패한다)
- `TOKEN_SIGNING_SECRET` 로테이션 = 발급된 초대 링크 전멸. 회수는 KV 레코드의
  `revoked` 플래그로 하고 시크릿을 돌리지 않는다. 무료로 돌릴 수 있는 유일한 시점은
  KEYS 네임스페이스가 비어 있을 때다 (`npx wrangler kv key list -c wrangler.deploy.toml
  --binding KEYS`가 `[]`)
- 초대 발급에는 Keychain의 사본이 필요하다:
  `export TOKEN_SIGNING_SECRET=$(security find-generic-password -a "$USER" -s interview-token-signing-secret -w)`
- 후속(R4): Vectorize 인덱스는 임베딩 차원 확정 후 vectorize.tf로 추가
