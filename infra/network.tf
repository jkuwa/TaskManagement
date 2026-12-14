# ネットワーク（VPC・サブネット・インターネットゲートウェイ・ルートテーブル）
#
# VPC 10.0.0.0/16
# ├─ パブリックサブネット 10.0.1.0/24（AZ-a）  … EC2 を置く。インターネットとつながる
# ├─ プライベートサブネット 10.0.11.0/24（AZ-a） … RDS 用
# └─ プライベートサブネット 10.0.12.0/24（AZ-b） … RDS 用（RDS は別々の AZ のサブネットが2つ必要）

# このリージョンで今使える AZ（アベイラビリティゾーン）の一覧を読む
# 名前（ap-southeast-2a など）を直接書かず、先頭の2つを使う
data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  az_a = data.aws_availability_zones.available.names[0]
  az_b = data.aws_availability_zones.available.names[1]
}

# VPC：AWS の中の自分専用のネットワーク
resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"

  # VPC の中で DNS（名前→IP の変換）を使えるようにする
  # RDS の接続先は名前（xxx.rds.amazonaws.com）なので、EC2 から引けるように有効にする
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = "${var.project}-vpc"
  }
}

# パブリックサブネット：EC2 を置く場所
resource "aws_subnet" "public_a" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.1.0/24"
  availability_zone = local.az_a

  # ここで起動した EC2 に、パブリック IP アドレスを自動で付ける（Mac から SSH・ブラウザでつなぐため）
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.project}-public-a"
  }
}

# プライベートサブネット（2つ）：RDS を置く場所
# インターネットへの経路を持たせないので、外から直接はつながらない
resource "aws_subnet" "private_a" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.11.0/24"
  availability_zone = local.az_a

  tags = {
    Name = "${var.project}-private-a"
  }
}

resource "aws_subnet" "private_b" {
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.12.0/24"
  availability_zone = local.az_b

  tags = {
    Name = "${var.project}-private-b"
  }
}

# インターネットゲートウェイ：VPC とインターネットをつなぐ出入り口
resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project}-igw"
  }
}

# パブリックサブネット用のルートテーブル（通信の行き先の表）
# VPC の外（0.0.0.0/0）あての通信を、インターネットゲートウェイに送る
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = {
    Name = "${var.project}-public-rt"
  }
}

# 上のルートテーブルを、パブリックサブネットにだけ関連付ける
# プライベートサブネットは VPC の初期のルートテーブル（VPC の中だけ）のまま。NAT Gateway は作らない（料金が高いため）
resource "aws_route_table_association" "public_a" {
  subnet_id      = aws_subnet.public_a.id
  route_table_id = aws_route_table.public.id
}
