resource "local_file" "wrangler_deploy" {
  filename = "${path.module}/../../workers/interview/wrangler.deploy.toml"
  # 기본값 0777(world-writable)을 좁힌다. 시크릿은 없고 KV ID뿐이지만 쓰기 권한을 열 이유가 없다.
  file_permission = "0644"
  content = templatefile("${path.module}/templates/wrangler.deploy.toml.tftpl", {
    worker_name = var.worker_name
    keys_id     = cloudflare_workers_kv_namespace.this["KEYS"].id
    sessions_id = cloudflare_workers_kv_namespace.this["SESSIONS"].id
    counters_id = cloudflare_workers_kv_namespace.this["COUNTERS"].id
    corpus_id   = cloudflare_workers_kv_namespace.this["CORPUS"].id
    drills_id   = cloudflare_workers_kv_namespace.this["DRILLS"].id

    access_team_domain = var.access_team_domain
    access_aud         = var.access_aud
    owner_email        = var.owner_email
    anthropic_base_url = var.anthropic_base_url
  })
}
