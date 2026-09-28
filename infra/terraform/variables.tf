variable "account_id" {
  type        = string
  description = "Cloudflare account ID"
}

variable "zone_id" {
  type        = string
  description = "chan99k.dev zone ID"
}

variable "zone_name" {
  type    = string
  default = "chan99k.dev"
}

variable "worker_name" {
  type    = string
  default = "interview-worker"
}

# 워커가 서빙하는 호스트네임. 면접 API와 블로그 정적 산출물이 같은 오리진이라
# 별도의 interview 서브도메인이 없다 — 이 하나가 사이트 전체다.
variable "blog_hostname" {
  type    = string
  default = "blog.chan99k.dev"
}

# 워커 시크릿 이름 목록 — 문서화 용도. 값은 `wrangler secret put`로 주입(TF는 값 미관리).
variable "worker_secret_names" {
  type    = list(string)
  default = ["TOKEN_SIGNING_SECRET", "ANTHROPIC_API_KEY", "SLACK_DRILL_WEBHOOK_URL"]
}

# Cloudflare Access(/admin 경로) 설정값. 시크릿이 아니라 식별자라 평문 변수로 둔다.
variable "access_team_domain" {
  type    = string
  default = "chan99k.cloudflareaccess.com"
}

# /admin Access 애플리케이션의 AUD 태그. Access 앱 생성 후 실값으로 채운다.
variable "access_aud" {
  type    = string
  default = "placeholder_access_aud"
}

# Claude API 오리진 재지정. 빈 문자열이면 워커가 api.anthropic.com을 직접 부른다.
# 2026-08-17: Workers에서 직접 호출 시 Anthropic 엣지가 403으로 막는다(ADR 참조).
# AI Gateway 경유 값: https://gateway.ai.cloudflare.com/v1/<account_id>/<gateway_id>/anthropic
variable "anthropic_base_url" {
  type    = string
  default = ""
}

# 이 주소로 Access를 통과한 사람만 owner가 된다.
variable "owner_email" {
  type    = string
  default = "kjkj5868@gmail.com"
}
