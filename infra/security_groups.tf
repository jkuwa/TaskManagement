# セキュリティグループ（EC2・RDS ごとのファイアウォール）

# EC2 用：SSH（22番）と HTTP（80番）を、自分の IP からだけ受け付ける
# 8080番（Spring Boot）は開けない。ブラウザからは Nginx（80番）経由でだけ使う
resource "aws_security_group" "ec2" {
  name        = "${var.project}-ec2-sg"
  description = "Allow SSH and HTTP from my IP only"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "SSH from my IP"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = [var.my_ip_cidr]
  }

  ingress {
    description = "HTTP from my IP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = [var.my_ip_cidr]
  }

  # 出ていく通信はすべて許可する
  # Terraform で作ると、アウトバウンドは何も許可されない状態になる（コンソールの初期値とは違う）。
  # これを書き忘れると、user_data の dnf install（Java・Nginx のダウンロード）や RDS への接続が失敗する
  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1" # すべてのプロトコル
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.project}-ec2-sg"
  }
}

# RDS 用：PostgreSQL（5432番）を、EC2 用のセキュリティグループが付いたサーバーからだけ受け付ける
# IP アドレスではなくセキュリティグループで指定するので、EC2 を作り直して IP が変わっても設定を変えなくてよい
resource "aws_security_group" "rds" {
  name        = "${var.project}-rds-sg"
  description = "Allow PostgreSQL from EC2 only"
  vpc_id      = aws_vpc.main.id

  ingress {
    description     = "PostgreSQL from EC2"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.ec2.id]
  }

  # egress は書かない（アウトバウンドは何も許可しない）
  # セキュリティグループは「ステートフル」で、受け付けた通信への応答は自動で返せる。RDS から外に出ていく必要はない

  tags = {
    Name = "${var.project}-rds-sg"
  }
}
