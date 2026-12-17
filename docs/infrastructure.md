# インフラ構成書：Trello風タスク管理アプリ

アプリを AWS で動かすときの構成をまとめる。インフラは `infra/` の Terraform で作り、EC2 上の設定ファイルは `deploy/` に置いている。作成・デプロイ・削除の手順は [README](../README.md) の「AWS へのデプロイ」を参照。

## 1. 方針

- ローカルと同じアプリ（React + Spring Boot + PostgreSQL）を、**EC2 1台と RDS 1台**の最小の構成で動かす
- 一般には公開しない。EC2 への接続（HTTP・SSH）は、開発者の IP アドレスからだけ受け付ける
- インフラは Terraform（IaC）だけで作る。AWS のマネジメントコンソールで手作業の変更はしない
- 常時は動かさない。**使い終わったら `terraform destroy` で削除し、使うときに `terraform apply` で作り直す**（料金を抑えるため）

## 2. 前提

| 項目 | 内容 |
| --- | --- |
| AWS アカウント | 「新しい AWS エクスペリエンス」（AWS Builder ID でサインアップし、プロジェクト単位で管理する方式）のアカウント |
| リージョン | シドニー（`ap-southeast-2`）。新しい AWS エクスペリエンスでは、連絡先の国で自動で決まり、変えられない |
| 認証 | `aws login` で発行される、12時間で切れる一時的な認証情報を使う。期限のないアクセスキー（IAM ユーザー）は作らない |
| ツール | AWS CLI v2（2.32.0 以降）、Terraform（1.11 以降）、AWS プロバイダ 6.x |

## 3. 構成図

```
開発者の Mac
├─ ブラウザ ─ HTTP（80番）───┐
└─ ssh / scp（22番）─────────┤  どちらも開発者の IP からだけ許可
                             ▼
VPC 10.0.0.0/16（ap-southeast-2）
├─ パブリックサブネット 10.0.1.0/24（AZ-a）
│    EC2 t3.micro（Amazon Linux 2023）
│      Nginx（80番）─┬─ /      → /opt/app/dist（React のビルド結果）
│                    └─ /api/* → Spring Boot（localhost:8080）
│                                   │ PostgreSQL（5432番、EC2 からだけ許可）
│                                   ▼
├─ プライベートサブネット 10.0.11.0/24（AZ-a）─┐
└─ プライベートサブネット 10.0.12.0/24（AZ-b）─┴ RDS db.t4g.micro（PostgreSQL 18）

S3：Terraform の state 置き場（Terraform の外で作成）
```

## 4. AWS のリソース

| リソース | 内容 | Terraform |
| --- | --- | --- |
| VPC | 10.0.0.0/16。DNS サポート・DNS ホスト名を有効にする（EC2 から RDS の接続先を名前で引くため） | `network.tf` |
| サブネット | パブリック 1つ（EC2 用）、プライベート 2つ（RDS 用。RDS は別々の AZ のサブネットが2つ必要） | `network.tf` |
| インターネットゲートウェイ・ルートテーブル | パブリックサブネットだけ、0.0.0.0/0 をインターネットゲートウェイに向ける。プライベートサブネットは VPC の中だけ（NAT Gateway は作らない） | `network.tf` |
| セキュリティグループ | EC2 用・RDS 用の2つ（「5. 通信の許可」を参照） | `security_groups.tf` |
| EC2 | t3.micro（vCPU 2・メモリ 1 GiB）、Amazon Linux 2023（x86_64）。ルートボリュームは gp3 20 GB（暗号化）。CPU クレジットは standard（追加料金なし）。メタデータは IMDSv2 だけ | `ec2.tf` |
| キーペア | 開発者の Mac で作った SSH 鍵の公開鍵だけを登録する | `ec2.tf` |
| RDS | PostgreSQL 18、db.t4g.micro、gp3 20 GB（暗号化）。Single-AZ、インターネットからの接続なし（`publicly_accessible = false`） | `rds.tf` |
| DB サブネットグループ | プライベートサブネット 2つ | `rds.tf` |

すべてのリソースに `Project = taskmanagement`・`ManagedBy = terraform` のタグを付ける（`providers.tf`）。

## 5. 通信の許可（セキュリティグループ）

| 対象 | 方向 | ポート | 接続元・接続先 | 用途 |
| --- | --- | --- | --- | --- |
| EC2 | 受信 | 22（TCP） | 開発者の IP（/32） | SSH・scp |
| EC2 | 受信 | 80（TCP） | 開発者の IP（/32） | ブラウザ（Nginx） |
| EC2 | 送信 | すべて | 0.0.0.0/0 | パッケージのダウンロード、RDS への接続 |
| RDS | 受信 | 5432（TCP） | EC2 用セキュリティグループ | Spring Boot からの DB 接続 |
| RDS | 送信 | なし | ― | 不要（受け付けた通信への応答は自動で返る） |

- Spring Boot の 8080番は外に開けない。ブラウザからは Nginx（80番）経由でだけ使う
- 開発者の IP は Terraform の変数 `my_ip_cidr` で渡す。`/32`（IP アドレス1つ）以外は受け付けない
- HTTPS にはしない（ドメインも取らない）。代わりに接続元を開発者の IP に限る

## 6. EC2 上のアプリの配置

| もの | 場所 | 内容 |
| --- | --- | --- |
| Java・Nginx | ― | EC2 の初回起動時に user_data で入れる（Amazon Corretto 25 headless、Nginx） |
| フロントエンド | `/opt/app/dist/` | Mac で `npm run build` した結果を置く |
| バックエンド | `/opt/app/app.jar` | Mac で `./gradlew bootJar` した jar を置く |
| Nginx の設定 | `/etc/nginx/conf.d/taskmanagement.conf` | `deploy/nginx/taskmanagement.conf`。`/` で `dist/` を返し、`/api/` を Spring Boot に転送する |
| systemd の設定 | `/etc/systemd/system/taskmanagement.service` | `deploy/systemd/taskmanagement.service`。jar を ec2-user で常駐させる（Java のメモリ上限 512 MB、異常終了時は自動で起動し直す） |
| 環境変数 | `/etc/taskmanagement/app.env` | DB の接続先・ユーザー名・パスワード（ひな形は `deploy/app.env.example`）。root だけが読める権限（600） |

- Nginx は、ローカルの Vite の proxy（`frontend/vite.config.ts`）と同じ役割をする。そのため、フロントエンドのコードは変えずに済み、CORS の設定もいらない
- Spring Boot には、DB の接続先などを環境変数（`SPRING_DATASOURCE_URL`・`SPRING_DATASOURCE_USERNAME`・`SPRING_DATASOURCE_PASSWORD`）で渡す。アプリのコードと `application.properties` は変えない
- ビルドは Mac で行い、成果物を scp で送る。EC2 には Node.js を入れない（メモリ 1 GiB の EC2 でのビルドは、メモリ不足で失敗しやすいため）

## 7. データベース

| 項目 | 内容 |
| --- | --- |
| DB 名・マスターユーザー | どちらも `taskmanagement`（ローカルの `compose.yaml` と同じ） |
| テーブルの作成 | Spring Boot の起動時に Flyway が作る（ローカルと同じマイグレーション） |
| 接続 | EC2 からだけ。`sslmode=require` で通信を暗号化する |
| バックアップ | 取らない（自動バックアップなし、削除時の最終スナップショットなし） |

**データは残らない前提にしている。** `terraform destroy` で RDS を削除するとデータは消え、作り直すと空の DB になる。残したいデータがあるときは、削除の前に手動でスナップショットを取る（その分の料金がかかる）。

RDS は「停止」ではなく「削除」にしている。停止してもストレージの料金はかかり続け、7日たつと自動で起動するため。

## 8. 秘密情報の扱い

秘密情報や公開したくない値は、リポジトリに入れない。

| 情報 | 置き場所 | 扱い |
| --- | --- | --- |
| DB のパスワード | `infra/terraform.tfvars`（Git に入れない） | Terraform には `sensitive` な変数で渡し、RDS には書き込み専用の属性 `password_wo` で設定する（state に保存されない）。EC2 では `/etc/taskmanagement/app.env`（600）に置く |
| 開発者の IP アドレス | `infra/terraform.tfvars`（Git に入れない） | セキュリティグループの接続元に使う |
| state 用バケット名（アカウント ID を含む） | `infra/backend.hcl`（Git に入れない） | `terraform init -backend-config=backend.hcl` で渡す |
| SSH の秘密鍵 | 開発者の Mac の `~/.ssh/` | AWS にもリポジトリにも置かない。公開鍵だけを AWS に登録する |
| AWS の認証情報 | 開発者の Mac（`aws login`） | 12時間で切れる一時的なものだけを使う |

それぞれ、見本のファイル（`*.example`）だけをリポジトリに入れている。

## 9. Terraform の構成

| ファイル | 内容 |
| --- | --- |
| `infra/versions.tf` | Terraform・プロバイダのバージョン、state の置き場所（S3 backend） |
| `infra/providers.tf` | AWS プロバイダの設定（リージョン、共通のタグ） |
| `infra/variables.tf` | 入力する変数（リージョン、IP アドレス、インスタンスのサイズ、DB のパスワードなど） |
| `infra/network.tf` | VPC・サブネット・インターネットゲートウェイ・ルートテーブル |
| `infra/security_groups.tf` | EC2 用・RDS 用のセキュリティグループ |
| `infra/ec2.tf` | キーペア・EC2（user_data を含む） |
| `infra/rds.tf` | DB サブネットグループ・RDS |
| `infra/outputs.tf` | EC2 の IP アドレス、SSH のコマンド、RDS の接続先など |
| `infra/terraform.tfvars.example` | 変数の値の見本 |
| `infra/backend.hcl.example` | state 用バケットの設定の見本 |

**state の置き場所**

- S3 バケット `taskmanagement-tfstate-<アカウント ID>` の `prod/terraform.tfstate` に置く
- バケットはバージョニングを有効にし、パブリックアクセスをすべてブロックしている。state は暗号化して保存する
- ロックは S3 のロックファイル（`use_lockfile`）で行い、同時に apply されないようにする
- このバケットだけは Terraform の外（AWS CLI）で作る。Terraform 自身の state を置く場所を、Terraform で作ることはできないため。`terraform destroy` でも消えない

## 10. 料金の目安

正確な額は AWS の料金ページで確認する。

| もの | 24時間動かした場合 / 月 | 1時間あたり |
| --- | --- | --- |
| EC2（t3.micro）＋ディスク | 約 $10〜11 | 約 $0.015 |
| RDS（db.t4g.micro）＋ストレージ 20 GB | 約 $20〜23 | 約 $0.03 |
| パブリック IPv4 アドレス（EC2 に1つ） | 約 $3.6 | 約 $0.005 |
| S3（state 置き場） | ほぼ $0 | ― |
| **合計** | **約 $35〜40** | **約 $0.05** |

- 使っている時間の分だけかかるので、使い終わったら削除する。1日 2〜3時間の利用なら、月に数ドルで済む
- NAT Gateway（約 $45/月〜）は使わない
- Free プランのうちは無料クレジットから引かれる。Paid プランにしたら、プロジェクトの spend limit（月の上限額）を設定する

## 11. AI（Claude Code）での操作

Terraform や AWS CLI のコマンドは Claude Code に実行させることがあるため、`.claude/settings.json` で次のように制限している。

| 設定 | 対象のコマンド |
| --- | --- |
| 毎回人が確認する（`ask`） | `terraform apply`、`terraform destroy`、`aws ... delete-*`、`aws ... terminate-*`、`aws s3 rm`、`aws s3 rb` |
| 禁止（`deny`） | `aws iam create-access-key`、`aws iam create-user`、`aws iam create-login-profile`（期限のない認証情報やユーザーを作るコマンド） |

`aws login` のブラウザでのログインは人が行い、認証情報を AI に渡さない。

## 参考

- [Compare sign-up options（新しい AWS エクスペリエンスと従来の方式の違い）](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html)
- [Sign in using the AWS CLI](https://docs.aws.amazon.com/accounts/latest/reference/sign-in-new.html)
- [AWS Regions for your projects](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)
- [Create a spend limit](https://docs.aws.amazon.com/accounts/latest/reference/create-spend-limit.html)
