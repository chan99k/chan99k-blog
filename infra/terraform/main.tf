locals {
  kv_bindings = ["KEYS", "SESSIONS", "COUNTERS", "CORPUS", "DRILLS"]
}

# v5 스키마: account_id, title
resource "cloudflare_workers_kv_namespace" "this" {
  for_each   = toset(local.kv_bindings)
  account_id = var.account_id
  title      = "interview-${lower(each.key)}"
}

# R2 백업 버킷은 제거했다(2026-08-17). 워커 코드에 참조가 0건이고, 계정에 R2가
# 활성화돼 있지 않아 apply를 막기만 했다. KV 백업 기능을 실제로 착수할 때
# 재도입하되, 그 시점에 R2가 맞는 선택인지 다시 판단한다.
# 참고 스키마(v5): account_id, name, location(apac/eeur/enam/weur/wnam/oc)
