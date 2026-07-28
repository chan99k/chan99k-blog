terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

provider "cloudflare" {}

variable "account_id" {
  type = string
}

# state 저장용 R2 버킷. bootstrap 자체 state는 로컬(gitignore).
resource "cloudflare_r2_bucket" "tf_state" {
  account_id = var.account_id
  name       = "tf-state"
  location   = "apac"
}
