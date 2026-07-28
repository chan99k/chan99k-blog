# v5 스키마: account_id, hostname, service, zone_id, zone_name
# 주의: 이 리소스가 도메인 라우팅을 소유하므로 wrangler.deploy.toml에는 routes를 선언하지 않는다.
resource "cloudflare_workers_custom_domain" "interview" {
  account_id = var.account_id
  hostname   = var.interview_hostname
  service    = var.worker_name
  zone_id    = var.zone_id
  zone_name  = var.zone_name
}
