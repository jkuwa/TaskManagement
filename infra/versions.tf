# Terraform 本体とプロバイダのバージョン、state（状態ファイル）の置き場所の設定

terraform {
  # use_lockfile（S3 だけで state をロックする機能）が使えるのは Terraform 1.10 以降
  required_version = ">= 1.10"

  required_providers {
    # AWS を操作するためのプロバイダ（HashiCorp 公式）
    # "~> 6.0" は「6.x の中で最新のものを使う（7.0 には上げない）」という意味
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # state を S3 に置く設定（バケットは docs/aws-setup.md の Step 8 で CLI から作成済み）
  # ※ backend の中では変数（var.xxx）が使えないので、値を直接書く
  # ※ バケット名（アカウント ID 入り）は公開リポジトリに載せないよう、Git に入れない backend.hcl に分けている。
  #    初期化は terraform init -backend-config=backend.hcl で行う（見本は backend.hcl.example）
  backend "s3" {
    key          = "prod/terraform.tfstate" # バケットの中での state ファイルの置き場所
    region       = "ap-southeast-2"
    use_lockfile = true # 実行中は .tflock ファイルを置いて、同時に apply されないようにする
  }
}
