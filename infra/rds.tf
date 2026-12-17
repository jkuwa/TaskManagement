# RDS（管理付きのデータベース。PostgreSQL）
#
# network.tf のプライベートサブネット（2つ）に1台だけ作る。インターネットには公開せず、EC2 からだけ接続できる。
# テーブルは、EC2 で Spring Boot を起動したときに Flyway が自動で作る。

# DB サブネットグループ：RDS を置いてよいサブネットの組み合わせ
# RDS は1台だけでも、別々の AZ にあるサブネットが2つ必要（AWS の決まり）
resource "aws_db_subnet_group" "main" {
  name       = "${var.project}-db-subnet-group"
  subnet_ids = [aws_subnet.private_a.id, aws_subnet.private_b.id] # network.tf のプライベートサブネット

  tags = {
    Name = "${var.project}-db-subnet-group"
  }
}

# RDS インスタンス（PostgreSQL）
resource "aws_db_instance" "main" {
  identifier = "${var.project}-db" # AWS 上での RDS の名前

  # PostgreSQL 18（ローカルの compose.yaml と同じメジャーバージョン）
  # メジャーバージョンだけを書くと、マイナーバージョン（18.x）は AWS の最新が使われる
  engine         = "postgres"
  engine_version = "18"
  instance_class = var.db_instance_class

  # ストレージ（データを保存するディスク）
  allocated_storage = 20    # GB（RDS の最小）
  storage_type      = "gp3" # 今の標準の SSD
  storage_encrypted = true  # 暗号化する（追加料金なし）

  # 最初に作る DB とマスターユーザー。名前はローカル（compose.yaml）と同じ taskmanagement にする
  db_name  = var.project
  username = var.project

  # パスワードは terraform.tfvars から読む（Git には入れない）
  # password_wo は「書き込み専用」の属性で、値が state ファイル（S3 の tfstate）に保存されない（Terraform 1.11 以降）
  # 値を変えただけでは Terraform は変化に気づけないので、パスワードを変えるときは password_wo_version の数字を1つ増やす
  password_wo         = var.db_password
  password_wo_version = 1

  # ネットワーク
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.rds.id] # security_groups.tf の RDS 用 SG（EC2 からの 5432 番だけ許可）
  publicly_accessible    = false                       # インターネットから接続できるアドレスを付けない
  multi_az               = false                       # 予備の DB を別の AZ に置かない（学習用なので1台だけ）

  # 使い終わったら terraform destroy で消すための設定（docs/infrastructure.md の「7. データベース」）
  skip_final_snapshot      = true  # 削除するときに最後のバックアップを残さない（残すと料金がかかり続ける）
  deletion_protection      = false # 削除できないようにする保護をかけない
  delete_automated_backups = true  # 自動バックアップも一緒に消す
  backup_retention_period  = 0     # 自動バックアップを取らない（学習用で、データは destroy で消える前提）

  # 設定の変更を、メンテナンスの時間まで待たずにすぐ反映する
  apply_immediately = true

  tags = {
    Name = "${var.project}-db"
  }
}
