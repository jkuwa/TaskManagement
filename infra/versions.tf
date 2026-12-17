# Terraform 本体とプロバイダのバージョン、state（状態ファイル）の置き場所の設定

terraform {
  # use_lockfile（S3 だけで state をロックする機能）は Terraform 1.10 以降、
  # password_wo（state に残らない書き込み専用の属性。rds.tf で使う）は Terraform 1.11 以降で使える
  required_version = ">= 1.11"

  required_providers {
    # AWS を操作するためのプロバイダ（HashiCorp 公式）
    # "~> 6.0" は「6.x の中で最新のものを使う（7.0 には上げない）」という意味
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # state を S3 に置く設定（バケットは Terraform の外で、README の「AWS へのデプロイ」の準備で CLI から作る）
  # ※ backend の中では変数（var.xxx）が使えないので、値を直接書く
  # ※ バケット名（アカウント ID 入り）は公開リポジトリに載せないよう、Git に入れない backend.hcl に分けている。
  #    初期化は terraform init -backend-config=backend.hcl で行う（見本は backend.hcl.example）
  backend "s3" {
    key          = "prod/terraform.tfstate" # バケットの中での state ファイルの置き場所
    region       = "ap-southeast-2"
    use_lockfile = true # 実行中は .tflock ファイルを置いて、同時に apply されないようにする
    encrypt      = true # state ファイルを S3 で暗号化して保存する（バケットの初期設定でも暗号化されるが、意図をはっきりさせる）
  }
}
