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

variable "interview_hostname" {
  type    = string
  default = "interview.chan99k.dev"
}

# 워커 시크릿 이름 목록 — 문서화 용도. 값은 `wrangler secret put`로 주입(TF는 값 미관리).
variable "worker_secret_names" {
  type    = list(string)
  default = ["TOKEN_SIGNING_SECRET", "ANTHROPIC_API_KEY"]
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

# 이 주소로 Access를 통과한 사람만 owner가 된다.
variable "owner_email" {
  type    = string
  default = "kjkj5868@gmail.com"
}
