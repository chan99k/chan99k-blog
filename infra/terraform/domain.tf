# v5 스키마: account_id, hostname, service, zone_id, zone_name
# 주의: 이 리소스가 도메인 라우팅을 소유하므로 wrangler.deploy.toml에는 routes를 선언하지 않는다.
#
# 이 워커는 면접 API만이 아니라 블로그 정적 산출물까지 함께 서빙한다([assets] out/).
# 그래서 붙는 호스트네임은 블로그 도메인 그 자체다 — 별도의 interview 서브도메인은
# 두지 않는다(2026-08-15 폐기, 어디에도 노출한 적이 없어 리다이렉트도 남기지 않는다).
#
# 전환 주의: 한 호스트네임이 Pages custom domain과 Workers custom domain을 동시에
# 가질 수는 없다. 이 리소스를 apply하기 전에 Pages 쪽에서 먼저 도메인을 해제해야 한다.
# Pages 프로젝트 자체는 지우지 않는다 — 도메인을 되돌리는 것이 유일한 롤백 경로다.
resource "cloudflare_workers_custom_domain" "blog" {
  account_id = var.account_id
  hostname   = var.blog_hostname
  service    = var.worker_name
  zone_id    = var.zone_id
  zone_name  = var.zone_name
}
