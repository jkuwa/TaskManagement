# AWS デプロイの準備手順

このアプリを AWS にデプロイする前の準備（アカウントの保護、認証設定、ツールのインストール、Terraform の state 置き場の作成）をまとめる。AWS・IaC・Terraform を初めて使う人向けに、基礎の解説も入れている。

## 0. このドキュメントのゴール

- AWS のマネジメントコンソール（ブラウザの管理画面）をできるだけ使わずに、**AWS CLI と Terraform（コマンド）だけで** AWS にアプリを公開できる状態にする
- そのコマンドを **AI（Claude Code）に実行させても安全な**認証設定にする

> コンソールを使うのは「アカウント作成」「ルートユーザーの保護」「IAM Identity Center の有効化」の最初の1回だけ。ここはコマンドではできない（または、やるべきでない）部分。

---

## 1. 基礎知識

### 1-1. AWS とは

Amazon が提供する**クラウド**サービス。サーバー・データベース・ストレージなどを、自分で機械を買わずに「使った分だけ」借りられる。

| このアプリで使うもの | AWS のサービス | ひとことで |
| --- | --- | --- |
| 画面（React のビルド結果） | **S3** | ファイル置き場 |
| 画面を世界に配信・HTTPS 化 | **CloudFront** | CDN（配信の窓口） |
| API（Spring Boot） | **ECS on Fargate** | Docker コンテナを、サーバー管理なしで動かす |
| コンテナのイメージ置き場 | **ECR** | AWS 版の Docker Hub |
| リクエストをコンテナに振り分け | **ALB** | ロードバランサー |
| データベース（PostgreSQL） | **RDS** | 管理付きのデータベース |
| ネットワーク | **VPC** | AWS 内の自分専用ネットワーク |
| DB のパスワードを保管 | **Secrets Manager** | 秘密情報の金庫 |
| 「誰が何をできるか」 | **IAM / IAM Identity Center** | 権限・ログインの管理 |

**リージョン：** AWS のデータセンターがある地域。日本向けなら東京（`ap-northeast-1`）を使う。

### 1-2. IaC（Infrastructure as Code）とは

インフラ（サーバー・ネットワーク・DB など）の構成を、**コードとして書いて管理する**考え方。

| | 手作業（コンソール） | IaC |
| --- | --- | --- |
| 再現性 | 手順書どおりにやっても、ミスが起こりやすい | 同じコードなら同じ環境ができる |
| 変更の記録 | 誰が何を変えたか残りにくい | Git で差分・履歴・レビューができる |
| 後片付け | 消し忘れが起こりやすい（＝課金が続く） | コマンド1つで全部消せる |
| AI との相性 | 画面操作は AI に任せにくい | コードとコマンドなので AI に任せやすい |

### 1-3. Terraform とは

HashiCorp 社が作った IaC ツール。**「あるべき姿」を `.tf` ファイルに書くと、今の状態との差分を計算して、AWS を作成・変更・削除してくれる。**

```hcl
# 例：S3 バケットを1つ作る
provider "aws" {
  region = "ap-northeast-1"
}

resource "aws_s3_bucket" "frontend" {
  bucket = "taskmanagement-frontend-123456789012"
}
```

| 用語 | 意味 |
| --- | --- |
| provider | どのクラウドを操作するか（今回は `aws`） |
| resource | 作るもの1つ1つ（バケット、DB など） |
| variable / output | 入力値／作った結果の出力（URL など） |
| module | resource をまとめた部品 |
| **state（状態ファイル）** | Terraform が「自分が何を作ったか」を記録するファイル。**とても大事** |

基本のコマンドは4つ。

```sh
terraform init      # 初期化（provider のダウンロードなど）。最初とプロバイダ変更時
terraform plan      # 「何を作る／変える／消すか」を表示するだけ（AWS は変わらない）
terraform apply     # plan の内容を実際に AWS に反映する（課金が始まる）
terraform destroy   # Terraform で作ったものを全部消す
```

> **鉄則：apply の前に必ず plan を読む。** 特に `destroy`（削除）や `replace`（作り直し）が出ていないかを確認する。

### 1-4. AWS CLI とは

AWS をターミナルから操作するコマンド（例：`aws s3 ls`）。Terraform も、内部では CLI と同じ**認証情報**を使って AWS を操作する。

### 1-5. 認証の考え方（いちばん大事）

AWS には「誰として操作するか」が3種類ある。

| 種類 | 何か | 使い方 |
| --- | --- | --- |
| **ルートユーザー** | アカウント作成に使ったメールアドレスのユーザー。何でもできる | **普段は使わない。** MFA を付けてしまっておく |
| IAM ユーザー＋アクセスキー | 期限のない「合言葉」で CLI を使う、昔からの方法 | **使わない。** キーが漏れると不正利用され、高額請求の原因になる |
| **IAM Identity Center（SSO）** | ブラウザでログインすると、**数時間で切れる一時的な鍵**が CLI に渡される | **これを使う** |

一時的な鍵なら、PC にずっと残る秘密がない。AI に操作させる場合も、鍵の期限が切れれば何もできなくなるので安全。

---

## 2. このアプリの構成案

```
ブラウザ
   │ HTTPS
   ▼
CloudFront ──（/ ）──────▶ S3（React のビルド結果 dist/）
   │
   └──（/api/*）──▶ ALB ──▶ ECS Fargate（Spring Boot コンテナ）──▶ RDS（PostgreSQL）
                                         ▲
                              ECR（コンテナイメージ）
```

- フロントは `/api/...` という**相対パス**で API を呼んでいる（`frontend/vite.config.ts` の proxy と同じ考え方）。CloudFront でパスごとに振り分ければ、同じドメインで動き、CORS の設定がいらない
- DB の接続先・パスワードは、Spring Boot の環境変数（`SPRING_DATASOURCE_URL` など）で上書きできる。パスワードは Secrets Manager から ECS に渡す
- Flyway のマイグレーションはアプリの起動時に自動で流れる

**料金の目安（東京・24時間動かしっぱなしの場合。正確な額は AWS の料金ページで確認する）**

| もの | 目安 / 月 |
| --- | --- |
| ALB | 約 $20 |
| ECS Fargate（0.25 vCPU / 0.5〜1 GB × 1台） | 約 $10〜15 |
| RDS（db.t4g.micro） | 約 $15〜20 |
| S3 / CloudFront / ECR | 数ドル以下 |

- 課金されやすい落とし穴は **NAT Gateway（約 $45/月〜）**。この構成では使わない
- 学習用なら、**使い終わったら `terraform destroy` で消す**のがいちばんの節約。もう一度 `apply` すれば同じ環境に戻せる（DB のデータは消える）

---

## 3. 準備の手順

### Step 1. AWS アカウントを作る（コンソール）

1. https://aws.amazon.com/ から「アカウントを作成」
2. メールアドレス・クレジットカード・電話番号を登録し、サポートプランは「ベーシック（無料）」を選ぶ
3. 新規アカウントには無料枠やクレジットがある。条件は時期で変わるので、登録時の画面で確認する

> **AWS Builder ID は AWS アカウントではない。** Builder ID は個人のプロフィール（Amazon Q Developer、AWS Skill Builder、AWS Builder Center などで使う）で、サーバーや DB を作ることはできない。マネジメントコンソールにもサインインできない。デプロイには、ここで作る AWS アカウントが必要。
>
> | | AWS Builder ID | AWS アカウント |
> | --- | --- | --- |
> | 何か | 「個人」を表すプロフィール | リソース（サーバー・DB など）を入れる箱。支払い情報を持つ |
> | 料金 | 無料 | 使った分だけ課金される |
> | コンソール・CLI でリソースを操作 | できない | できる |
> | 番号 | なし | 12桁のアカウント ID |
>
> 同じメールアドレスで両方を作れるが、パスワードは別々に管理される。Builder ID を作っただけの場合は、この Step 1 で AWS アカウントを別に作る。

### Step 2. ルートユーザーを保護する（コンソール）

1. ルートユーザーでサインインし、右上のアカウント名 →「セキュリティ認証情報」
2. **MFA（多要素認証）を登録**する（スマホの認証アプリ、またはパスキー）
3. 「アクセスキー」が**作られていないこと**を確認する（作らない）

### Step 3. IAM Identity Center で作業用ユーザーを作る（コンソール）

1. リージョンを **東京（ap-northeast-1）** に切り替えてから、「IAM Identity Center」を開いて**有効化**する
2. **ユーザー**を作る（自分用。ユーザー名とメールアドレス）→ 届いた招待メールからパスワードと MFA を設定する
3. **許可セット（Permission set）**を作る：事前定義の `AdministratorAccess` を選ぶ
   - 学習用の個人アカウントなので管理者権限にする。チーム開発なら、権限はもっと絞る
4. 「AWS アカウント」→ 自分のアカウントに、作ったユーザーと許可セットを**割り当てる**
5. ダッシュボードに出る **AWS アクセスポータルの URL**（`https://d-xxxxxxxxxx.awsapps.com/start`）を控える

> ここから先は、ルートユーザーではなく、このユーザーで作業する。

### Step 4. AWS CLI と Terraform をインストールする

```sh
# AWS CLI（v2）
brew install awscli
aws --version            # aws-cli/2.x.x と出れば OK

# Terraform（HashiCorp 公式の tap から入れる）
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
terraform version        # Terraform v1.x.x と出れば OK
```

### Step 5. CLI と AWS をつなぐ（SSO の設定）

```sh
aws configure sso
```

聞かれた項目には、次のように答える。

| 質問 | 入力例 |
| --- | --- |
| SSO session name | `taskmanagement` |
| SSO start URL | Step 3 で控えたアクセスポータルの URL |
| SSO region | `ap-northeast-1` |
| SSO registration scopes | そのまま Enter |
| （ブラウザが開く） | ログインして「許可」 |
| アカウント・ロールの選択 | 自分のアカウント / `AdministratorAccess` |
| Default client Region | `ap-northeast-1` |
| CLI default output format | `json` |
| Profile name | `taskmanagement` |

設定は `~/.aws/config` に保存される。**秘密の鍵は保存されない。**

```sh
# 動作確認：「今、誰として AWS を操作しているか」を表示する
aws sts get-caller-identity --profile taskmanagement
```

`Account`（12桁の番号）と、`AWSReservedSSO_AdministratorAccess_...` を含む `Arn` が出れば成功。

**毎回 `--profile` を付けないで済むようにする**

```sh
export AWS_PROFILE=taskmanagement   # このターミナルの中だけ有効
```

**鍵の期限が切れたら**（数時間たつと `Token has expired` などのエラーが出る）

```sh
aws sso login --profile taskmanagement   # ブラウザでもう一度ログインする
```

### Step 6. 予算アラートを設定する（CLI）

使いすぎたときにメールが届くようにする。**最初に必ずやる。**

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

cat > budget.json <<'EOF'
{
  "BudgetName": "monthly-30usd",
  "BudgetLimit": { "Amount": "30", "Unit": "USD" },
  "TimeUnit": "MONTHLY",
  "BudgetType": "COST"
}
EOF

cat > notifications.json <<'EOF'
[
  {
    "Notification": {
      "NotificationType": "ACTUAL",
      "ComparisonOperator": "GREATER_THAN",
      "Threshold": 80,
      "ThresholdType": "PERCENTAGE"
    },
    "Subscribers": [
      { "SubscriptionType": "EMAIL", "Address": "自分のメールアドレス" }
    ]
  }
]
EOF

aws budgets create-budget \
  --account-id "$ACCOUNT_ID" \
  --budget file://budget.json \
  --notifications-with-subscribers file://notifications.json

rm budget.json notifications.json
```

→ その月の請求が $30 の 80%（$24）を超えるとメールが届く。

### Step 7. Terraform の state 置き場（S3）を作る（CLI）

state ファイルは、PC ではなく S3 に置く。PC が壊れても失われず、AI と自分が別々に実行しても**ロック**で衝突を防げる。

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
BUCKET=taskmanagement-tfstate-$ACCOUNT_ID   # バケット名は世界で一意にする必要がある

aws s3api create-bucket \
  --bucket "$BUCKET" \
  --region ap-northeast-1 \
  --create-bucket-configuration LocationConstraint=ap-northeast-1

# 履歴を残す（state を壊しても前の版に戻せる）
aws s3api put-bucket-versioning \
  --bucket "$BUCKET" \
  --versioning-configuration Status=Enabled

# 外部に公開されないようにする
aws s3api put-public-access-block \
  --bucket "$BUCKET" \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

Terraform 側では、次のように書いて使う（実装のときに作る）。

```hcl
terraform {
  backend "s3" {
    bucket       = "taskmanagement-tfstate-123456789012"
    key          = "prod/terraform.tfstate"
    region       = "ap-northeast-1"
    use_lockfile = true   # S3 だけでロックする（Terraform 1.10 以降）
  }
}
```

> この state 用バケットだけは Terraform の外で作る。Terraform 自身の state を置く場所を、Terraform で作ることはできないため（「鶏と卵」の問題）。

### Step 8. AI（Claude Code）に安全に操作させる設定

1. **Claude Code を起動する前に** `export AWS_PROFILE=taskmanagement` と `aws sso login` を済ませておく
   - AI にアクセスキーを渡したり、チャットに貼ったりしない
2. **危険なコマンドは必ず人が承認する**ようにする（`.claude/settings.json` の permissions に設定する）
   - `ask`（毎回確認）：`terraform apply`、`terraform destroy`、`aws ... delete-*`
   - `deny`（禁止）：`aws iam create-access-key` など、長期の鍵を作るコマンド
3. **AI に `terraform plan` を実行させ、結果を自分で読んでから** apply を承認する
4. Git に入れてはいけないファイルを `.gitignore` に入れておく

```gitignore
# Terraform
.terraform/
*.tfstate
*.tfstate.*
*.tfvars
!*.tfvars.example
crash.log
```

> `.terraform.lock.hcl`（プロバイダのバージョン固定ファイル）は **Git に入れる。** package-lock.json と同じ役割。

---

## 4. 準備のあとの流れ（実装フェーズ）

| 順番 | やること |
| --- | --- |
| ① | backend に `Dockerfile` を追加し、ローカルで動くことを確認する |
| ② | `infra/` に Terraform の土台を作る（backend 設定、VPC、ECR） |
| ③ | RDS・ECS・ALB を作り、API をデプロイする |
| ④ | S3・CloudFront を作り、フロントをデプロイする（`/api/*` を ALB に振り分け） |
| ⑤ | デプロイ手順を README にまとめる（destroy の手順も） |

---

## 5. よくあるつまずき

| 症状 | 原因と対処 |
| --- | --- |
| `Unable to locate credentials` | プロファイルを指定していない → `export AWS_PROFILE=taskmanagement` |
| `Token has expired` / `SSO session ... expired` | 一時的な鍵の期限切れ → `aws sso login` |
| `BucketAlreadyExists` | S3 のバケット名は世界で一意 → アカウント ID などを付ける |
| 思ったより請求が多い | NAT Gateway・RDS・ALB の消し忘れ → `terraform destroy`、Budgets のメールを確認 |
| `Error acquiring the state lock` | 別の場所で Terraform を実行中、または前回の実行が中断した → 実行中でないことを確かめてから `terraform force-unlock <ID>` |

## 6. 用語

- **IaC**：インフラをコードで管理すること
- **AWS Builder ID**：学習・開発ツール用の個人プロフィール。AWS アカウントとは別物で、これだけではデプロイできない
- **state**：Terraform が「作ったもの」を覚えておく台帳
- **plan / apply / destroy**：差分の確認 / 反映 / 全部削除
- **SSO**：一度のログインで複数のサービスを使える仕組み。ここでは「ブラウザでログインし、CLI に一時的な鍵を渡す」こと
- **MFA**：パスワードに加えて、スマホなどでも本人確認すること
- **リージョン**：AWS の地域（東京＝`ap-northeast-1`）
- **コンテナ / Docker イメージ**：アプリと実行環境をまとめた箱 / その設計図
