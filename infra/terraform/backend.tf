terraform {
  backend "s3" {
    key                         = "interview/terraform.tfstate"
    region                      = "auto"
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true
    # bucket, endpoints.s3 는 backend.hcl로 주입 (-backend-config=backend.hcl)
  }
}
