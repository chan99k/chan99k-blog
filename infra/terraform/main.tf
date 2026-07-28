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
