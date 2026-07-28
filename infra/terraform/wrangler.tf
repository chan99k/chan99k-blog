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
