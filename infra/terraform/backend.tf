# state는 이 기기의 저장소 밖 비밀값 폴더에 둔다 (local backend).
#
# 2026-11-29 이전에는 GCS 에 두었으나 그 GCP 프로젝트를 닫으면서 state 를 잃었고,
# Cloudflare 자원을 terraform import 로 다시 등록했다.
# 한 사람이 한 기기에서만 apply 하므로 원격 backend 의 잠금과 공유가 필요 없다.
# 대가: 이 파일이 유일한 사본이다. 기기를 바꾸면 함께 옮긴다.
#
# path는 backend.hcl로 주입 (-backend-config=backend.hcl)
terraform {
  backend "local" {}
}
