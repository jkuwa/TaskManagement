# 入力する値（変数）
# 値は terraform.tfvars に書く（Git には入れない。見本は terraform.tfvars.example）

variable "region" {
  description = "リソースを作るリージョン（プロジェクトのリージョン。新しい AWS エクスペリエンスでは変えられない）"
  type        = string
  default     = "ap-southeast-2"
}

variable "project" {
  description = "リソースの名前やタグに付ける、このアプリの名前"
  type        = string
  default     = "taskmanagement"
}

variable "my_ip_cidr" {
  description = "SSH（22番）と HTTP（80番）での接続を許可する、自分の IP アドレス（例：203.0.113.10/32）"
  type        = string

  # IP アドレス1つだけ（/32）になっているかをチェックする。0.0.0.0/0（全世界に公開）を防ぐ
  validation {
    condition     = can(cidrhost(var.my_ip_cidr, 0)) && endswith(var.my_ip_cidr, "/32")
    error_message = "my_ip_cidr は「IP アドレス/32」の形で、自分の IP だけを書いてください（例：203.0.113.10/32）。"
  }
}

variable "instance_type" {
  description = "EC2 のインスタンスタイプ（t3.micro：vCPU 2・メモリ 1 GiB）"
  type        = string
  default     = "t3.micro"
}

variable "ssh_public_key_path" {
  description = "EC2 に登録する SSH 公開鍵（.pub）のパス。秘密鍵ではなく、公開鍵を指定する"
  type        = string
  default     = "~/.ssh/taskmanagement-ec2.pub"
}

variable "db_instance_class" {
  description = "RDS のインスタンスクラス（db.t4g.micro：vCPU 2・メモリ 1 GiB、ARM の Graviton）"
  type        = string
  default     = "db.t4g.micro"
}

variable "db_password" {
  description = "RDS のマスターユーザー（taskmanagement）のパスワード。terraform.tfvars に書く（Git には入れない）"
  type        = string

  # sensitive にすると、plan や apply の画面にパスワードが表示されない（(sensitive value) と出る）
  sensitive = true

  # 短いパスワードを防ぐ。RDS の PostgreSQL では / @ " 空白 は使えないので、それもチェックする
  validation {
    condition     = length(var.db_password) >= 12 && !can(regex("[/@\" ]", var.db_password))
    error_message = "db_password は12文字以上で、/ @ \" 空白 を含まないものにしてください。"
  }
}
