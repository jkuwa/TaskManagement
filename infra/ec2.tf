# EC2（仮想サーバー）
#
# パブリックサブネットに1台だけ作る。フロント（Nginx が dist/ を返す）もバックエンド（Spring Boot）もこの1台に載せる。
# Nginx の設定・Spring Boot の systemd 登録・アプリの配置は、SSH で接続してから行う（README の「AWS へのデプロイ」）。

# 最新の Amazon Linux 2023（x86_64）の AMI（OS のイメージ）の ID を読む
# AWS が SSM パラメータストアで公開している「最新の AMI ID」を使う（AWS 公式の方法）
data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# キーペア：Mac で作った SSH 鍵のうち、公開鍵だけを AWS に登録する
# 秘密鍵（~/.ssh/taskmanagement-ec2）は Mac に置いたままにし、AWS にもリポジトリにも入れない
resource "aws_key_pair" "main" {
  key_name   = "${var.project}-key"
  public_key = file(pathexpand(var.ssh_public_key_path)) # ~ をホームフォルダに展開してから読む
}

# EC2 インスタンス
resource "aws_instance" "app" {
  ami                    = data.aws_ssm_parameter.al2023.value
  instance_type          = var.instance_type
  key_name               = aws_key_pair.main.key_name
  subnet_id              = aws_subnet.public_a.id      # network.tf のパブリックサブネット
  vpc_security_group_ids = [aws_security_group.ec2.id] # security_groups.tf の EC2 用セキュリティグループ

  # CPU クレジット：t3 は初期設定が unlimited（使い切っても全力で動くが、その分の追加料金がかかる）
  # standard にして、使い切ったら遅くなるだけ（追加料金なし）にする。講義の t2.micro と同じ動き
  credit_specification {
    cpu_credits = "standard"
  }

  # ルートボリューム（OS が入るディスク）
  root_block_device {
    volume_size = 20    # GB
    volume_type = "gp3" # 今の標準の SSD
    encrypted   = true  # ディスクを暗号化する（追加料金なし）
  }

  # インスタンスメタデータ（EC2 の中から自分の情報を読む仕組み）は、より安全な IMDSv2 だけを使う
  metadata_options {
    http_tokens = "required"
  }

  # 初回起動時に1回だけ自動で実行するスクリプト（root で動く）
  # 実行の結果（ログ）は、EC2 の中の /var/log/cloud-init-output.log で確認できる
  user_data = <<-EOF
    #!/bin/bash
    set -euxo pipefail

    dnf update -y
    # Java 25（Amazon Corretto。サーバーなので画面関係を省いた headless 版）と Nginx を入れる
    dnf install -y java-25-amazon-corretto-headless nginx

    # Nginx を起動し、EC2 を再起動しても自動で起動するようにする
    systemctl enable --now nginx

    # jar を置くフォルダを作り、ec2-user が書き込めるようにする（④ で scp するときに使う）
    mkdir -p /opt/app
    chown ec2-user:ec2-user /opt/app
  EOF

  # user_data は初回起動時にしか実行されないので、書き換えたら EC2 を作り直して反映させる
  user_data_replace_on_change = true

  # 新しい AMI が公開されるたびに EC2 が作り直されないよう、AMI の変化は無視する
  # （最新の AMI にしたいときは、terraform destroy してから apply し直す）
  lifecycle {
    ignore_changes = [ami]
  }

  tags = {
    Name = "${var.project}-ec2"
  }
}
