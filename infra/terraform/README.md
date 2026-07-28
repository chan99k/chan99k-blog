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
