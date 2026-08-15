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

도메인 전환(9번)부터 실사용자에게 영향이 간다. 그 앞까지는 언제든 중단할 수 있다.

1. state 버킷 생성 (최초 1회) — GCS다. Cloudflare 리소스가 아니라 TF state 저장소다

   ```bash
   gcloud storage buckets create gs://<버킷명> --location=asia-northeast3 --uniform-bucket-level-access
   gcloud storage buckets update gs://<버킷명> --versioning   # state 실수 복구용
   ```

2. `cp backend.hcl.example backend.hcl` 후 버킷명 기입 (gitignore),
   `cp terraform.tfvars.example terraform.tfvars` 후 account_id·zone_id 기입 (gitignore)
3. 인증 — 관리할 액세스 키가 없다

   ```bash
   gcloud auth application-default login   # GCS backend
   export CLOUDFLARE_API_TOKEN=...         # Cloudflare provider
   ```

4. `terraform -chdir=infra/terraform init -backend-config=backend.hcl`
5. `terraform -chdir=infra/terraform plan` — **생성 목록을 눈으로 읽는다.**
   특히 custom domain의 hostname이 `blog.chan99k.dev`인지 확인한다
6. `terraform -chdir=infra/terraform apply`  # KV×4·R2·custom domain·wrangler.deploy.toml
7. 빌드·배포: 레포 루트에서 `npm run build` → `cd workers/interview` →
   `npx wrangler deploy -c wrangler.deploy.toml`
8. 시크릿 주입: `npx wrangler secret put TOKEN_SIGNING_SECRET -c wrangler.deploy.toml`
   (ANTHROPIC_API_KEY 반복). **배포 이후**에 한다 — 워커가 없는 상태로 secret put을 하면
   워커를 새로 만들지 묻는 프롬프트가 뜬다. 시크릿은 재배포 없이 즉시 반영된다
9. **도메인 전환** — Cloudflare 대시보드에서 Pages의 `blog.chan99k.dev` custom domain을
   해제한 뒤 6번을 재적용한다(호스트네임을 Pages와 Workers가 동시에 가질 수 없다).
   Pages 프로젝트 자체는 남긴다 — 도메인을 되돌리는 것이 유일한 롤백 경로다
10. CORPUS 업로드: `node scripts/upload-corpus.mjs`
    확인: `npx wrangler kv key list -c wrangler.deploy.toml --binding CORPUS --remote`
11. Access 앱 생성 → AUD 회수 → 재적용·재배포 (아래 절 참조)
12. 검증 (아래 절)

## Cloudflare Access — /admin 경로에만 건다

self-hosted 애플리케이션을 **hostname + path**(`blog.chan99k.dev/admin`)로 만든다.

**Worker 단위 Access를 쓰지 않는다.** 워커에 직접 정책을 붙이면 연결된 모든 도메인과
프리뷰 URL이 함께 잠기고, 채용 담당자가 랜딩 페이지 대신 로그인 화면을 본다.
`src/interfaces/http/routes/admin.ts` 주석이 경고하는 사고가 정확히 이것이다.

앱 생성 후 AUD 태그를 `terraform.tfvars`의 `access_aud`에 넣고 `apply` → `wrangler deploy`를
다시 한다. AUD가 placeholder인 동안 `/admin`은 401이므로 2단 배포는 불가피하다.

## 검증 (시크릿 창 = 미인증 브라우저)

```
GET  https://blog.chan99k.dev/              → 200, 면접 진입 화면
GET  https://blog.chan99k.dev/blog/<발행글>  → 200
GET  https://blog.chan99k.dev/없는경로       → 404 (out/404.html)
GET  https://blog.chan99k.dev/health        → {"ok":true}
GET  https://blog.chan99k.dev/api/없는것     → 404 JSON (HTML이면 라우팅이 틀린 것)
GET  https://blog.chan99k.dev/admin         → cloudflareaccess.com 로그인으로 302
POST /api/interview/sessions (쿠키 없음)     → 401
```

`/`가 열리면서 `/admin`만 막히는지가 핵심이다. 둘 다 막히면 Access를 도메인·워커 단위로
건 것이므로 즉시 되돌린다.

마지막으로 초대 왕복을 1회 돈다 — `scripts/mint-invite.mjs`로 발급 → KV 등록 →
`?invite=`로 진입 → 실제 한 턴 대화 → `scripts/list-invites.mjs --remote`에 사용턴이
찍히는지. 여기서 처음으로 Claude 스트리밍 정상 경로가 실측된다.

## 경계

- 시크릿은 TF 미관리(v5에서 secret 리소스 삭제) — wrangler secret put 전담
- wrangler.toml(커밋)=테스트/로컬dev, wrangler.deploy.toml(TF생성)=배포.
  KV를 다루는 스크립트는 반드시 `-c wrangler.deploy.toml --remote`를 붙인다
- `TOKEN_SIGNING_SECRET` 로테이션 = 발급된 초대 링크 전멸. 회수는 KV 레코드의
  `revoked` 플래그로 하고 시크릿을 돌리지 않는다
- 후속(R4): Vectorize 인덱스는 임베딩 차원 확정 후 vectorize.tf로 추가
