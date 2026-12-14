# AWS プロバイダの設定
# 認証は環境変数 AWS_PROFILE（aws login で作ったプロファイル）から読む。鍵をここには書かない。

provider "aws" {
  region = var.region

  # このプロバイダで作るすべてのリソースに、自動で付けるタグ
  # （コンソールや CLI で「このアプリのリソースだけ」を絞り込めるようにする）
  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}
