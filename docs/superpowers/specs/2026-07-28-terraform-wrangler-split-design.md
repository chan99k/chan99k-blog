# Terraform(인프라) + wrangler(코드배포) 분리 도입 — 설계

- 상태: 설계 확정 대기 (사용자 리뷰 게이트)
- 날짜: 2026-07-28
- 관련 ADR: ADR-003(인프라 구성), ADR-023/024(Worker KV), ADR-026(Vectorize),
  ADR-028(Cloudflare Exit Strategy). 본 설계는 ADR-028의 **파생 결정**으로 새 ADR 기록 예정.
- 선행 조사: `docs/superpowers/specs/` 미존재 기준 신규. Inspection Report(2026-07-28) 반영.

## 1. 배경과 동기

`workers/interview`는 로컬 시뮬레이터(`wrangler dev` + `.dev.vars`)로만 동작했고
프로덕션 배포된 적이 없다. `wrangler.toml`의 KV namespace ID가 모두 `placeholder_*`이며
route/커스텀 도메인 설정이 없어, 현 상태로 `wrangler deploy` 시 인증·세션·rate limit·
budget(ADR-023/024)이 전부 깨진 워커가 만들어진다. 최초 프로덕션 셋업이 필요하다.

이 셋업을 명령형 수작업(수동 KV 생성 → ID 붙여넣기 → 시크릿 주입)으로 하는 대신,
**인프라를 Terraform(IaC)으로 선언**하고 **코드 배포는 wrangler**가 담당하도록 역할을
분리한다.

동기(둘 다):
1. 운영 재현성 — 비재현적 수작업 셋업을 코드로 고정. `terraform apply` 한 번으로
   인프라 재구축·이전 가능. ADR-028 exit strategy를 실질적으로 강화한다.
2. 포트폴리오 — IaC 실무 경험 자체가 신입 백엔드 차별화 요소. ADR-027이
   "PostgreSQL 직접 운영 경험"을 정당화한 논리와 동일 선상.

### ADR-028과의 정합성

ADR-028은 "선제적 추상화 레이어를 추가하지 않는다 / 멀티 클라우드 대비는 과잉 설계"라고
결정했다. 본 설계는 이와 충돌하지 않는다:

- ADR-028이 기각한 것은 **Worker 코드를 플랫폼 무관하게 래핑하는 코드 추상화**다.
  Terraform은 코드 추상화가 아니라 **단일 프로바이더(Cloudflare) 리소스 선언·재현 도구**다.
- TF는 CF 단일 프로바이더만 쓴다(멀티 클라우드 추상화 없음). exit strategy는 오히려
  "인프라가 코드로 문서화됨"으로 강화된다.
- 따라서 ADR-028을 뒤집는 것이 아니라, 새 근거(재현성 + 포트폴리오)로 IaC를 추가하는
  파생 결정으로 새 ADR에 기록한다.

## 2. 결정 요약

| 축 | 결정 |
|----|------|
| TF 관리 범위 | KV×4(KEYS/SESSIONS/COUNTERS/CORPUS) + `interview.chan99k.dev` route/도메인 + Vectorize 인덱스 + R2 버킷 |
| TF 비관리 | blog Cloudflare Pages(git 연동 자동배포 유지), 워커 스크립트 배포(=wrangler), SPA dist |
| state 백엔드 | R2 원격 백엔드(S3-compat). state 버킷은 bootstrap로 최초 1회 생성 |
| 시크릿 | **wrangler 전담**(`wrangler secret put`). TF는 이름만 문서화 — provider v5에서 `cloudflare_workers_secret` 리소스가 삭제됨 |
| ID 주입 | TF가 템플릿에서 배포용 wrangler 설정을 자동 생성 |
| provider | cloudflare provider **v5** 핀 고정 |
| 생성 대상 (R1) | `wrangler.deploy.toml`(배포 전용, gitignore). 기존 `wrangler.toml`(placeholder)은 테스트/로컬dev용으로 커밋 유지 |

## 3. 경계 원칙

핵심 분할선은 **값의 수명(lifetime)**이다.

- Terraform = 리소스의 "형상(shape)" — 존재, 바인딩, 라우팅, 인덱스 스펙. 안정적·선언적.
- wrangler = "휘발성 값 + 코드" — 시크릿 실값, 워커 스크립트, SPA dist. 자주 바뀜·명령형.

```
                 소유권 경계 (값의 수명 기준)
   Terraform (형상)          │          wrangler (값+코드)
 ─────────────────────────── │ ───────────────────────────
  KV namespace ×4 (존재)     │   시크릿 실값 (secret put)  ← 전담
  Vectorize 인덱스 (스펙)    │   워커 스크립트 (deploy)
  R2 버킷 (존재)             │   SPA web/dist (deploy)
  route/커스텀 도메인        │
```

시크릿은 provider v5에서 독립 리소스가 사라졌고(워커 스크립트 binding으로만 존재),
워커 스크립트는 wrangler가 배포하므로 시크릿은 전적으로 wrangler가 소유한다.
TF는 시크릿 "이름"만 문서화한다(§6).

## 4. 디렉터리 구조

```
infra/terraform/
  ├─ bootstrap/
  │   ├─ main.tf            # state용 R2 버킷 생성 (로컬 state, chicken-egg 해소)
  │   └─ README.md
  ├─ backend.tf             # R2 remote backend (S3-compat endpoint)
  ├─ providers.tf           # cloudflare provider, 버전 핀
  ├─ variables.tf           # account_id, zone_id, 도메인 등
  ├─ main.tf                # KV×4, R2 버킷, route/custom domain
  ├─ vectorize.tf           # Vectorize 인덱스 (차원 확정 시 활성, R4)
  ├─ wrangler.tf            # templatefile + local_file → wrangler.deploy.toml
  ├─ templates/
  │   └─ wrangler.deploy.toml.tftpl   # 배포 설정 SoT (KV ID 보간)
  ├─ outputs.tf             # KV ID 등 출력
  └─ README.md              # apply 순서·secret put 절차·트러블슈팅

workers/interview/
  ├─ wrangler.toml          # (커밋 유지) placeholder ID — 테스트/로컬dev용
  └─ wrangler.deploy.toml   # (gitignore) TF 생성 — 실 ID, 배포 전용
```

## 5. 테스트 정합성 (R1 — HIGH)

`workers/interview/vitest.config.ts:7`이 `wrangler: { configPath: "./wrangler.toml" }`로
wrangler.toml을 읽는다. 만약 wrangler.toml을 TF 생성물로 바꾸고 gitignore하면,
fresh checkout에서 `npm test`(vitest pool-workers)가 파일 부재로 전부 실패한다.

해결: **배포 설정 분리**.

- `wrangler.toml` (커밋 유지) — placeholder KV ID. miniflare는 KV를 바인딩 이름으로
  시뮬레이션하므로 실 ID가 불필요하다. 테스트·`wrangler dev` 로컬 개발이 이 파일을 쓴다.
- `wrangler.deploy.toml` (TF 생성, gitignore) — 실 KV ID + route. 배포 전용.
  `wrangler deploy -c wrangler.deploy.toml` 또는 package.json 스크립트로 지정.

이로써 테스트/로컬dev는 인프라 프로비저닝 없이 동작하고, 실배포만 TF 산출물에 의존한다.
vitest.config.ts는 변경하지 않는다.

## 6. 시크릿 흐름 (wrangler 전담)

provider v5에서 `cloudflare_workers_secret` 독립 리소스가 삭제되었다(v5 업그레이드 가이드:
"removed … use the Secrets Store, the `secret_text` binding on `cloudflare_workers_script`,
or the Workers Secrets API"). v5에서 시크릿은 워커 스크립트의 binding으로만 존재하는데,
워커 스크립트는 TF가 아니라 wrangler가 배포하므로 TF가 더미를 심을 대상이 없다.

따라서 시크릿은 **전적으로 wrangler가 소유**한다:

- 실값 주입: `wrangler secret put <NAME>` (또는 대시보드/Workers Secrets API)
- TF는 시크릿 **이름만 문서화**한다 — `variables.tf`에 목록 변수(값 없음, validation용) +
  `README.md`에 주입 절차. "무엇을 넣어야 하는가"는 코드로 남되, 값은 state/코드에 없다.

대상 시크릿(3개): `TOKEN_SIGNING_SECRET`, `TRIAL_KEY_SEED`, `ANTHROPIC_API_KEY`
(`.dev.vars.example` + 워커 코드 참조와 이름 일치 유지).

절차(R3): 인프라 `apply` 후 워커를 배포하기 전 **`wrangler secret put ×3`으로 실값 주입**이
배포 절차의 필수 단계다. Secrets Store(v5 신기능)는 3개 시크릿 규모에서 과설계라 채택하지 않는다.

## 7. 배포 플로우

```
[bootstrap — 최초 1회]
  cd infra/terraform/bootstrap && terraform apply   # state용 R2 버킷 생성
  R2 API 토큰(S3-compat) 발급 → backend.tf 자격증명 구성

[terraform apply — 인프라]
  ├─ KV namespace ×4 생성 → 실 ID (outputs)
  ├─ R2 버킷 · route/custom domain 생성
  ├─ (차원 확정 시) Vectorize 인덱스 생성
  └─ local_file: templates/*.tftpl + 실 ID → workers/interview/wrangler.deploy.toml

[wrangler secret put ×3 — 실 시크릿]   # 워커 배포 전, 순서 중요 (R3)

[코드 배포]
  cd workers/interview && npx wrangler deploy -c wrangler.deploy.toml
  # 로컬 wrangler 3.114.17 사용 (디렉터리 밖 npx는 4.x를 받으므로 금지)
```

## 8. provider 인증·자격증명

- Cloudflare provider: `CLOUDFLARE_API_TOKEN`(스코프 토큰) 환경변수. account_id/zone_id는
  `variables.tf` + `terraform.tfvars`(gitignore).
- R2 backend: S3-compat access key id/secret + R2 endpoint. state 버킷 전용 토큰.
- 어떤 자격증명도 코드/커밋/state에 평문 포함하지 않는다.

## 9. .gitignore 반영

추가 항목:
```
# Terraform
infra/terraform/**/.terraform/
infra/terraform/**/*.tfstate
infra/terraform/**/*.tfstate.*
infra/terraform/**/*.tfvars
infra/terraform/**/.terraform.tfstate.lock.info
# 배포 전용 생성물
workers/interview/wrangler.deploy.toml
```
`.terraform.lock.hcl`(provider 잠금)은 **커밋한다**(재현성).

## 10. 열린 이슈

| # | 이슈 | 대응 |
|---|------|------|
| R4 | Vectorize 인덱스 차원/metric 미확정(ADR-026 임베딩 모델 의존) | `vectorize.tf`만 후속 apply로 분리. 나머지 리소스 선행 |
| R5 | cloudflare provider 버전 ↔ 로컬 wrangler 3.114.17(toml) 정합 | **provider v5 핀 고정**(v5에서 secret 리소스 삭제 확인됨). 생성물은 toml 포맷 유지. 각 리소스 속성은 v5 스키마 기준 |
| — | route vs custom domain 방식 선택 | 구현 계획에서 `cloudflare_workers_custom_domain` 우선 검토 |

## 11. 스코프 아웃

- blog Cloudflare Pages를 TF로 가져오지 않는다(잘 도는 git 자동배포 보존).
- 멀티 클라우드/코드 추상화 없음(ADR-028 정신 유지, 단일 프로바이더).
- 실제 프로덕션 `wrangler deploy` 실행은 본 spec 범위 밖 — IaC 골격 + `terraform plan`
  통과까지가 범위. 실배포는 별도 승인(인프라 리소스 생성·시크릿·DNS 관여).

## 12. 성공 기준

1. `terraform validate` / `terraform fmt -check` 통과, `terraform plan`이 의도한
   리소스(KV×4, R2, route)만 생성으로 표시. 시크릿은 TF 관리 밖(wrangler 전담).
2. `cd workers/interview && npm test` 여전히 통과(R1 — 커밋 wrangler.toml 유지 확인).
3. 새 ADR에 "TF=재현성 도구(ADR-028 파생)" 근거·경계 원칙 기록.
4. README에 bootstrap → apply → secret put → deploy 순서가 재현 가능하게 문서화.
