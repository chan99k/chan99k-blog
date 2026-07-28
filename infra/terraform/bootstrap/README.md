# Bootstrap — Terraform state 버킷 생성

메인 구성이 R2 remote backend를 쓰려면 state 버킷이 먼저 존재해야 한다(chicken-egg).
이 구성은 로컬 state로 그 버킷만 생성한다. 최초 1회만 실행한다.

    export CLOUDFLARE_API_TOKEN=...
    terraform -chdir=infra/terraform/bootstrap init
    terraform -chdir=infra/terraform/bootstrap apply -var account_id=<ACCOUNT_ID>

이후 R2 → Manage R2 API Tokens에서 S3-compat 자격증명(access key id/secret)을 발급하고,
메인 구성 backend init 시 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY 환경변수로 제공한다.
