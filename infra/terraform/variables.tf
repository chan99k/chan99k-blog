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
  default = ["TOKEN_SIGNING_SECRET", "TRIAL_KEY_SEED", "ANTHROPIC_API_KEY"]
}
