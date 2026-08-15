# state는 GCS에 둔다.
#
# R2(S3 호환)를 쓰면 access key/secret을 별도 발급해 AWS_* 환경변수로 넘겨야 하고,
# state 버킷을 만들기 위한 부트스트랩 구성이 하나 더 필요했다(chicken-egg).
# GCS backend는 Application Default Credentials로 인증하므로 관리할 키가 없고,
# 버킷은 gcloud 한 줄로 만든다 — 별도 TF 구성이 필요 없다.
#
# 인증: gcloud auth application-default login
# bucket, prefix는 backend.hcl로 주입 (-backend-config=backend.hcl)
terraform {
  backend "gcs" {}
}
