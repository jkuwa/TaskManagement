# 作った結果の出力（terraform output で表示できる）
# ネットワーク・セキュリティグループの ID と、EC2・RDS の接続先をまとめておく

output "vpc_id" {
  description = "VPC の ID"
  value       = aws_vpc.main.id
}

output "public_subnet_id" {
  description = "EC2 を置くパブリックサブネットの ID"
  value       = aws_subnet.public_a.id
}

output "private_subnet_ids" {
  description = "RDS を置くプライベートサブネット（2つ）の ID"
  value       = [aws_subnet.private_a.id, aws_subnet.private_b.id]
}

output "ec2_security_group_id" {
  description = "EC2 用セキュリティグループの ID"
  value       = aws_security_group.ec2.id
}

output "rds_security_group_id" {
  description = "RDS 用セキュリティグループの ID"
  value       = aws_security_group.rds.id
}

output "ec2_public_ip" {
  description = "EC2 のパブリック IP アドレス（ブラウザでは http://<この IP>/ で開く）"
  value       = aws_instance.app.public_ip
}

output "ssh_command" {
  description = "EC2 に SSH で接続するコマンド"
  # 秘密鍵のパスは、公開鍵のパス（var.ssh_public_key_path）の末尾の .pub を取って作る
  value = "ssh -i ${trimsuffix(var.ssh_public_key_path, ".pub")} ec2-user@${aws_instance.app.public_ip}"
}

output "rds_endpoint" {
  description = "RDS の接続先のホスト名（EC2 の中からだけ接続できる）"
  value       = aws_db_instance.main.address
}

output "rds_port" {
  description = "RDS のポート番号"
  value       = aws_db_instance.main.port
}
