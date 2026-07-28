# Terraform(인프라) + wrangler(코드배포) 분리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** interview-worker의 Cloudflare 인프라(KV×4/route/R2)를 Terraform으로 선언하고, TF가 배포용 wrangler 설정을 생성하며, 코드 배포는 wrangler가 담당하도록 IaC 골격을 구축한다.

**Architecture:** provider v5 단일 프로바이더로 리소스를 선언한다. state는 R2 원격 백엔드(bootstrap로 버킷 최초 생성). 시크릿은 wrangler 전담(v5에서 secret 리소스 삭제). TF는 `local_file`로 `wrangler.deploy.toml`(실 ID, gitignore)을 생성하고, 기존 `wrangler.toml`(placeholder)은 테스트/로컬dev용으로 커밋 유지한다.

**Tech Stack:** Terraform ≥1.6, cloudflare provider ~>5.0, hashicorp/local provider, wrangler 3.114.17(로컬), R2(S3-compat) backend.

## Global Constraints

- provider: `cloudflare/cloudflare` **~> 5.0** 핀 고정. 리소스 속성은 v5 스키마 기준.
- 시크릿(`TOKEN_SIGNING_SECRET`/`TRIAL_KEY_SEED`/`ANTHROPIC_API_KEY`)은 **wrangler 전담** — 코드/커밋/state에 평문 포함 금지. TF는 이름만 문서화.
- `workers/interview/wrangler.toml`(커밋, placeholder ID)은 **유지** — `vitest.config.ts`가 configPath로 의존(R1). TF 생성물은 `wrangler.deploy.toml`(gitignore).
- 로컬 wrangler 3.114.17 사용 — `cd workers/interview` 후 `npx`로만 실행(디렉터리 밖 npx는 4.x를 받음).
- **범위 밖**: 실 Cloudflare 대상 `terraform apply`·프로덕션 `wrangler deploy`. in-session 검증은 `fmt`/`validate`(-backend=false) + worker `npm test`.
- 인증: `CLOUDFLARE_API_TOKEN`(provider), R2 backend는 `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`(R2 토큰) 환경변수. 토큰 하드코딩 금지.
- git: Conventional Commits — type 영문, subject 한국어, 마침표 없음, **Co-Authored-By 금지**. 한국어 메시지는 Write 임시파일 + `git commit -F` 후 삭제.
- 검증 명령: `terraform -chdir=infra/terraform fmt -check` / `... init -backend=false` / `... validate`.
- 선결: `terraform` 설치 필요(`brew install terraform`). 미설치 시 검증 스텝 실행 불가.

---

### Task 1: .gitignore + Terraform 골격(provider/variables)

**Files:**
- Modify: `.gitignore`
- Create: `infra/terraform/providers.tf`
- Create: `infra/terraform/variables.tf`
- Create: `infra/terraform/terraform.tfvars.example`

**Interfaces:**
- Produces: `var.account_id`, `var.zone_id`, `var.zone_name`, `var.worker_name`(기본 `interview-worker`), `var.interview_hostname`(기본 `interview.chan99k.dev`), `var.worker_secret_names`(문서화용 list). provider `cloudflare` ~>5.0, `local`.

- [ ] **Step 1: `.gitignore`에 Terraform 산출물 추가**

기존 `workers/*/.dev.vars`, `workers/*/dist/` 항목 아래에 append:

```gitignore
# Terraform
infra/terraform/**/.terraform/
infra/terraform/**/*.tfstate
infra/terraform/**/*.tfstate.*
infra/terraform/**/*.tfvars
infra/terraform/**/backend.hcl
infra/terraform/**/.terraform.tfstate.lock.info
# TF가 생성하는 배포 전용 wrangler 설정
workers/interview/wrangler.deploy.toml
```
(`.terraform.lock.hcl`은 커밋 대상이므로 무시하지 않는다.)

- [ ] **Step 2: `providers.tf` 작성**

```hcl
terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
}

# 인증: CLOUDFLARE_API_TOKEN 환경변수 (토큰 하드코딩 금지)
provider "cloudflare" {}
```

- [ ] **Step 3: `variables.tf` 작성**

```hcl
variable "account_id" {
  type        = string
  description = "Cloudflare account ID"
}

variable "zone_id" {
  type        = string
  description = "chan99k.dev zone ID"
}

variable "zone_name" {
  type    = string
  default = "chan99k.dev"
}

variable "worker_name" {
  type    = string
  default = "interview-worker"
}

variable "interview_hostname" {
  type    = string
  default = "interview.chan99k.dev"
}

# 워커 시크릿 이름 목록 — 문서화 용도. 값은 `wrangler secret put`로 주입(TF는 값 미관리).
variable "worker_secret_names" {
  type    = list(string)
  default = ["TOKEN_SIGNING_SECRET", "TRIAL_KEY_SEED", "ANTHROPIC_API_KEY"]
}
```

- [ ] **Step 4: `terraform.tfvars.example` 작성**(실제 `terraform.tfvars`는 gitignore)

```hcl
account_id = "<your-cloudflare-account-id>"
zone_id    = "<chan99k.dev-zone-id>"
```

- [ ] **Step 5: 검증**

Run: `terraform -chdir=infra/terraform fmt -check && terraform -chdir=infra/terraform init -backend=false && terraform -chdir=infra/terraform validate`
Expected: fmt 차이 없음, init 성공(provider 다운로드), `Success! The configuration is valid.`

- [ ] **Step 6: 커밋**

```bash
git add .gitignore infra/terraform/providers.tf infra/terraform/variables.tf infra/terraform/terraform.tfvars.example
git commit -F <msg>   # "chore: Terraform 골격·provider v5 핀·gitignore 추가"
```

---

### Task 2: 핵심 리소스 — KV×4 + R2 버킷 + outputs

**Files:**
- Create: `infra/terraform/main.tf`
- Create: `infra/terraform/outputs.tf`

**Interfaces:**
- Consumes: `var.account_id`.
- Produces: `cloudflare_workers_kv_namespace.this[<BINDING>].id` (BINDING ∈ KEYS/SESSIONS/COUNTERS/CORPUS), `cloudflare_r2_bucket.backup`, output `kv_namespace_ids`(map).

- [ ] **Step 1: `main.tf` 작성 (KV×4 + R2)**

```hcl
locals {
  kv_bindings = ["KEYS", "SESSIONS", "COUNTERS", "CORPUS"]
}

# v5 스키마: account_id, title
resource "cloudflare_workers_kv_namespace" "this" {
  for_each   = toset(local.kv_bindings)
  account_id = var.account_id
  title      = "interview-${lower(each.key)}"
}

# v5 스키마: account_id, name, location(옵션, apac/eeur/enam/weur/wnam/oc)
resource "cloudflare_r2_bucket" "backup" {
  account_id = var.account_id
  name       = "interview-backup"
  location   = "apac"
}
```

- [ ] **Step 2: `outputs.tf` 작성**

```hcl
output "kv_namespace_ids" {
  description = "바인딩명 → KV namespace ID"
  value       = { for k, ns in cloudflare_workers_kv_namespace.this : k => ns.id }
}

output "r2_backup_bucket" {
  value = cloudflare_r2_bucket.backup.name
}
```

- [ ] **Step 3: 검증**

Run: `terraform -chdir=infra/terraform fmt -check && terraform -chdir=infra/terraform validate`
Expected: `Success! The configuration is valid.`

- [ ] **Step 4: 커밋**

```bash
git add infra/terraform/main.tf infra/terraform/outputs.tf
git commit -F <msg>   # "feat: Terraform KV×4·R2 버킷 리소스 선언"
```

---

### Task 3: route/커스텀 도메인 (workers_custom_domain)

**Files:**
- Create: `infra/terraform/domain.tf`

**Interfaces:**
- Consumes: `var.account_id`, `var.interview_hostname`, `var.worker_name`, `var.zone_id`, `var.zone_name`.
- Produces: `cloudflare_workers_custom_domain.interview` (interview.chan99k.dev → interview-worker 매핑).

- [ ] **Step 1: `domain.tf` 작성**

```hcl
# v5 스키마: account_id, hostname, service, zone_id, zone_name
# 주의: 이 리소스가 도메인 라우팅을 소유하므로 wrangler.deploy.toml에는 routes를 선언하지 않는다.
resource "cloudflare_workers_custom_domain" "interview" {
  account_id = var.account_id
  hostname   = var.interview_hostname
  service    = var.worker_name
  zone_id    = var.zone_id
  zone_name  = var.zone_name
}
```

- [ ] **Step 2: 검증**

Run: `terraform -chdir=infra/terraform fmt -check && terraform -chdir=infra/terraform validate`
Expected: `Success! The configuration is valid.`

- [ ] **Step 3: 커밋**

```bash
git add infra/terraform/domain.tf
git commit -F <msg>   # "feat: Terraform interview.chan99k.dev 커스텀 도메인 매핑"
```

---

### Task 4: 배포 설정 자동 생성 (local_file + 템플릿) — R1 핵심

**Files:**
- Create: `infra/terraform/wrangler.tf`
- Create: `infra/terraform/templates/wrangler.deploy.toml.tftpl`
- Verify (unchanged): `workers/interview/wrangler.toml`, `workers/interview/vitest.config.ts`

**Interfaces:**
- Consumes: `cloudflare_workers_kv_namespace.this[*].id`, `var.worker_name`.
- Produces: `workers/interview/wrangler.deploy.toml`(gitignore) — 실 KV ID가 채워진 배포 전용 설정. `[assets]`는 기존 wrangler.toml과 동일, routes 미선언(도메인은 Task 3이 소유).

- [ ] **Step 1: 템플릿 `templates/wrangler.deploy.toml.tftpl` 작성**

기존 `workers/interview/wrangler.toml`을 기준으로 하되 KV id를 보간하고 route는 넣지 않는다:

```toml
name = "${worker_name}"
main = "src/index.ts"
compatibility_date = "2024-11-01"
compatibility_flags = ["nodejs_compat"]

[[kv_namespaces]]
binding = "KEYS"
id = "${keys_id}"

[[kv_namespaces]]
binding = "SESSIONS"
id = "${sessions_id}"

[[kv_namespaces]]
binding = "COUNTERS"
id = "${counters_id}"

[[kv_namespaces]]
binding = "CORPUS"
id = "${corpus_id}"

[assets]
directory = "./web/dist"
binding = "ASSETS"
not_found_handling = "single-page-application"
run_worker_first = true
```

- [ ] **Step 2: `wrangler.tf` 작성**

```hcl
resource "local_file" "wrangler_deploy" {
  filename = "${path.module}/../../workers/interview/wrangler.deploy.toml"
  content = templatefile("${path.module}/templates/wrangler.deploy.toml.tftpl", {
    worker_name = var.worker_name
    keys_id     = cloudflare_workers_kv_namespace.this["KEYS"].id
    sessions_id = cloudflare_workers_kv_namespace.this["SESSIONS"].id
    counters_id = cloudflare_workers_kv_namespace.this["COUNTERS"].id
    corpus_id   = cloudflare_workers_kv_namespace.this["CORPUS"].id
  })
}
```

- [ ] **Step 3: 검증 (TF validate)**

Run: `terraform -chdir=infra/terraform fmt -check && terraform -chdir=infra/terraform validate`
Expected: `Success! The configuration is valid.` (validate는 값 미해결이므로 KV id 참조 OK)

- [ ] **Step 4: 검증 (R1 — 테스트 무영향 확인)**

Run: `cd workers/interview && npm test`
Expected: 기존 테스트 전부 PASS. `wrangler.toml`(커밋본)과 `vitest.config.ts`는 미변경 — 생성물은 별도 `wrangler.deploy.toml`이므로 테스트 경로에 영향 없음.

- [ ] **Step 5: 커밋**

```bash
git add infra/terraform/wrangler.tf infra/terraform/templates/wrangler.deploy.toml.tftpl
git commit -F <msg>   # "feat: TF가 배포용 wrangler.deploy.toml 생성(테스트용 wrangler.toml 분리)"
```

---

### Task 5: R2 원격 state 백엔드 + bootstrap

**Files:**
- Create: `infra/terraform/bootstrap/main.tf`
- Create: `infra/terraform/bootstrap/README.md`
- Create: `infra/terraform/backend.tf`
- Create: `infra/terraform/backend.hcl.example`

**Interfaces:**
- bootstrap는 독립 구성(로컬 state)으로 state용 R2 버킷을 생성한다. main 구성은 그 버킷을 S3-compat backend로 사용한다.

- [ ] **Step 1: `bootstrap/main.tf` 작성 (로컬 state, chicken-egg 해소)**

```hcl
terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

provider "cloudflare" {}

variable "account_id" {
  type = string
}

# state 저장용 R2 버킷. bootstrap 자체 state는 로컬(gitignore).
resource "cloudflare_r2_bucket" "tf_state" {
  account_id = var.account_id
  name       = "tf-state"
  location   = "apac"
}
```

- [ ] **Step 2: `bootstrap/README.md` 작성**

```markdown
# Bootstrap — Terraform state 버킷 생성

메인 구성이 R2 remote backend를 쓰려면 state 버킷이 먼저 존재해야 한다(chicken-egg).
이 구성은 로컬 state로 그 버킷만 생성한다. 최초 1회만 실행한다.

    export CLOUDFLARE_API_TOKEN=...
    terraform -chdir=infra/terraform/bootstrap init
    terraform -chdir=infra/terraform/bootstrap apply -var account_id=<ACCOUNT_ID>

이후 R2 → Manage R2 API Tokens에서 S3-compat 자격증명(access key id/secret)을 발급하고,
메인 구성 backend init 시 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY 환경변수로 제공한다.
```

- [ ] **Step 3: `backend.tf` 작성 (R2 = S3-compat)**

backend 블록은 변수 보간이 불가하므로 endpoint/bucket은 `-backend-config`로 주입한다:

```hcl
terraform {
  backend "s3" {
    key                         = "interview/terraform.tfstate"
    region                      = "auto"
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true
    # bucket, endpoints.s3 는 backend.hcl로 주입 (-backend-config=backend.hcl)
  }
}
```

- [ ] **Step 4: `backend.hcl.example` 작성**(실제 `backend.hcl`은 gitignore)

```hcl
bucket    = "tf-state"
endpoints = { s3 = "https://<ACCOUNT_ID>.r2.cloudflarestorage.com" }
```

- [ ] **Step 5: 검증**

Run: `terraform -chdir=infra/terraform/bootstrap fmt -check && terraform -chdir=infra/terraform/bootstrap init -backend=false && terraform -chdir=infra/terraform/bootstrap validate`
Expected: bootstrap `Success! The configuration is valid.`
Run: `terraform -chdir=infra/terraform fmt -check`
Expected: 차이 없음. (메인 backend init은 R2 자격증명 필요 → in-session 미실행, README에 절차 기재)

- [ ] **Step 6: 커밋**

```bash
git add infra/terraform/bootstrap/ infra/terraform/backend.tf infra/terraform/backend.hcl.example
git commit -F <msg>   # "feat: Terraform R2 remote state 백엔드·bootstrap 추가"
```

---

### Task 6: 운영 문서(README) + 새 ADR

**Files:**
- Create: `infra/terraform/README.md`
- Modify: `ADR.md` (새 ADR append)

**Interfaces:**
- 문서만. Vectorize(R4)는 여기서 "차원 확정 후 `vectorize.tf` 추가"로 후속 명시.

- [ ] **Step 1: `infra/terraform/README.md` 작성**

전체 재현 절차를 담는다:

```markdown
# interview-worker 인프라 (Terraform)

인프라=Terraform / 코드배포=wrangler. 설계: docs/superpowers/specs/2026-07-28-terraform-wrangler-split-design.md

## 최초 셋업 순서
1. bootstrap: state 버킷 생성 (bootstrap/README.md)
2. R2 S3-compat 자격증명 발급 → backend.hcl 작성(gitignore)
3. `export CLOUDFLARE_API_TOKEN=...` / `export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...`
4. `terraform -chdir=infra/terraform init -backend-config=backend.hcl`
5. `terraform -chdir=infra/terraform apply`  # KV×4·R2·도메인·wrangler.deploy.toml 생성
6. 시크릿 주입: `cd workers/interview` 후
   `npx wrangler secret put TOKEN_SIGNING_SECRET` (TRIAL_KEY_SEED, ANTHROPIC_API_KEY 반복)
7. CORPUS 업로드: scripts/ 업로드 스크립트 실행
8. 코드 배포: `cd workers/interview && npx wrangler deploy -c wrangler.deploy.toml`

## 경계
- 시크릿은 TF 미관리(v5에서 secret 리소스 삭제) — wrangler secret put 전담
- wrangler.toml(커밋)=테스트/로컬dev, wrangler.deploy.toml(TF생성)=배포
- 후속(R4): Vectorize 인덱스는 임베딩 차원 확정 후 vectorize.tf로 추가
```

- [ ] **Step 2: `ADR.md`에 새 ADR append**

ADR-028 파생 결정으로 아래 요지를 기록(번호는 기존 목록 확인 후 최신 번호+1 부여):

```markdown
## ADR-0NN. IaC 도입 — Terraform(인프라) + wrangler(코드배포) 분리

**상태**: 확정 (2026-07-28)

**맥락**: interview-worker가 프로덕션 배포된 적 없고 wrangler.toml KV ID가 placeholder.
최초 셋업을 비재현적 수작업 대신 IaC로 고정한다.

**결정**: 인프라(KV×4/route/R2/Vectorize)는 Terraform(cloudflare provider v5, R2 remote state),
코드배포·시크릿은 wrangler. TF가 배포용 wrangler.deploy.toml 생성.

**ADR-028과의 정합성**: ADR-028이 기각한 것은 "코드 추상화 레이어"다. Terraform은 단일
프로바이더(CF) 리소스 재현 도구이지 멀티클라우드 추상화가 아니며, 인프라를 코드로 문서화해
exit strategy를 강화한다. 포트폴리오 근거는 ADR-027(직접 운영 경험) 논리와 동일.

**경계**: 시크릿은 v5에서 secret 리소스가 삭제되어 wrangler 전담. blog Pages는 git 자동배포 유지.
```

- [ ] **Step 3: 검증 (문서 정합)**

Run: `terraform -chdir=infra/terraform fmt -check && terraform -chdir=infra/terraform validate`
Expected: 여전히 valid. README 절차가 Task 1~5 산출물과 일치하는지 육안 확인.

- [ ] **Step 4: 커밋**

```bash
git add infra/terraform/README.md ADR.md
git commit -F <msg>   # "docs: Terraform 인프라 README·IaC 도입 ADR 추가"
```

---

## Self-Review

**Spec coverage:**
- §2 결정표(KV/R2/도메인/state/시크릿/ID주입/provider) → Task 1~5 매핑 완료
- §5 R1(테스트 정합) → Task 4 Step 4 (`npm test`) + wrangler.toml 유지
- §6 시크릿 wrangler 전담 → Task 6 README secret put 절차, TF 미선언
- §7 배포 플로우 → Task 6 README 순서
- §9 gitignore → Task 1 Step 1
- §12 성공기준 → fmt/validate(각 Task), npm test(Task 4), ADR(Task 6), README(Task 6)
- §10 R4(Vectorize) → Task 6에서 후속으로 명시(차원 미확정이라 이번 미구현) — 의도적 defer

**Placeholder scan:** 모든 스텝에 실제 HCL/명령 포함. "적절한 처리" 류 없음.

**Type consistency:** `cloudflare_workers_kv_namespace.this[<BINDING>].id`가 Task 2 정의 →
Task 4 소비에서 동일 키(KEYS/SESSIONS/COUNTERS/CORPUS) 사용. `var.worker_name` Task 1→3→4 일관.

## 범위 밖 (별도 승인 필요)
- 실 Cloudflare 대상 `bootstrap apply` / `terraform apply` (계정 리소스 생성)
- `wrangler secret put` 실값 주입 / CORPUS 업로드 / `wrangler deploy` (프로덕션)
- Vectorize `vectorize.tf` (임베딩 차원 확정 후, R4)
