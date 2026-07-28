output "kv_namespace_ids" {
  description = "바인딩명 → KV namespace ID"
  value       = { for k, ns in cloudflare_workers_kv_namespace.this : k => ns.id }
}

output "r2_backup_bucket" {
  value = cloudflare_r2_bucket.backup.name
}
