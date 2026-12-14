# AWS デプロイの準備手順

このアプリを AWS にデプロイする前の準備（サインインの保護、CLI の認証設定、ツールのインストール、Terraform の state 置き場の作成）をまとめる。AWS・IaC・Terraform を初めて使う人向けに、基礎の解説も入れている。

> **前提：** このドキュメントは、2026年9月から新規ユーザー向けに提供されている **「新しい AWS エクスペリエンス」**（AWS Builder ID でサインアップし、「プロジェクト」単位で管理する方式）のアカウントを前提にしている。従来の方式（ルートユーザーのメールアドレスで作るアカウント）とは、認証・リージョン・予算の仕組みが違う。

## 0. このドキュメントのゴール

- AWS のマネジメントコンソール（ブラウザの管理画面）をできるだけ使わずに、**AWS CLI と Terraform（コマンド）だけで** AWS にアプリをデプロイできる状態にする（学習用なので一般公開はせず、自分だけが使える形にする）
- そのコマンドを **AI（Claude Code）に実行させても安全な**認証設定にする

> ブラウザを使うのは「サインアップ」「MFA の登録」「プロジェクトのリージョン・アカウント ID の確認」と、CLI の認証（`aws login`）でログインするときだけ。

---

## 1. 基礎知識

### 1-1. AWS とは

Amazon が提供する**クラウド**サービス。サーバー・データベース・ストレージなどを、自分で機械を買わずに「使った分だけ」借りられる。

| このアプリで使うもの | AWS のサービス | ひとことで |
| --- | --- | --- |
| 画面（React のビルド結果）と API（Spring Boot） | **EC2** | 仮想サーバー（1台借りて、中に Nginx と Spring Boot を入れる） |
| データベース（PostgreSQL） | **RDS** | 管理付きのデータベース |
| ネットワーク | **VPC** | AWS 内の自分専用ネットワーク |
| 通信の許可（ポートと接続元） | **セキュリティグループ**（VPC の機能） | サーバーごとのファイアウォール |
| Terraform の state 置き場 | **S3** | ファイル置き場（「Step 8」で作る） |
| 「誰が何をできるか」 | **IAM** | 権限の管理 |

これらはすべて、新しい AWS エクスペリエンスで使えるサービスの一覧に入っている。

**リージョン：** AWS のデータセンターがある地域。新しい AWS エクスペリエンスでは**自分では選べない**（「3. Step 3」を参照）。

### 1-2. 新しい AWS エクスペリエンスの仕組み

| 用語 | 意味 |
| --- | --- |
| **AWS Builder ID** | 「個人」を表すプロフィール。新しいエクスペリエンスでは、これがアカウントの持ち主になる（**ルートユーザーはない**） |
| **プロジェクト** | リソースをまとめる単位。1つのプロジェクトに1つの AWS アカウント（プロジェクトアカウント）が入っている。コンソール右上に出るのはプロジェクト名 |
| **AWS Settings** | プロジェクト・請求・セキュリティを管理する画面（settings.aws.com） |
| **Free プラン / Paid プラン** | 最初は Free プラン（無料クレジットの範囲で使える。アップグレードするまで課金されない）。Paid プランにすると、プロジェクトごとに月の上限額（spend limit）を決められる |
| **advanced features（高度な機能）** | リージョンの自由な選択などができるようになる。**一度有効にすると元に戻せず、spend limit もなくなる**。このアプリでは使わない |

従来の方式との主な違い：

| | 従来の方式 | 新しい AWS エクスペリエンス |
| --- | --- | --- |
| アカウントの持ち主 | ルートユーザー（メールアドレス） | AWS Builder ID |
| CLI の認証 | IAM Identity Center（`aws configure sso`） | **`aws login`**（IAM Identity Center は使えない） |
| コンソールにログインできる IAM ユーザー | 作れる | 作れない（IAM ユーザー・ロールはプログラムからの利用だけ） |
| リージョン | 自由に選べる | 連絡先の国で自動で決まり、変えられない |
| 使いすぎ対策 | AWS Budgets（通知だけ） | spend limit（上限に達するとプロジェクトが一時停止する） |

### 1-3. IaC（Infrastructure as Code）とは

インフラ（サーバー・ネットワーク・DB など）の構成を、**コードとして書いて管理する**考え方。

| | 手作業（コンソール） | IaC |
| --- | --- | --- |
| 再現性 | 手順書どおりにやっても、ミスが起こりやすい | 同じコードなら同じ環境ができる |
| 変更の記録 | 誰が何を変えたか残りにくい | Git で差分・履歴・レビューができる |
| 後片付け | 消し忘れが起こりやすい（＝課金が続く） | コマンド1つで全部消せる |
| AI との相性 | 画面操作は AI に任せにくい | コードとコマンドなので AI に任せやすい |

### 1-4. Terraform とは

HashiCorp 社が作った IaC ツール。**「あるべき姿」を `.tf` ファイルに書くと、今の状態との差分を計算して、AWS を作成・変更・削除してくれる。**

```hcl
# 例：S3 バケットを1つ作る
provider "aws" {
  region = "ap-southeast-2" # プロジェクトのリージョンに合わせる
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

### 1-5. AWS CLI とは

AWS をターミナルから操作するコマンド（例：`aws s3 ls`）。Terraform も、内部では CLI と同じ**認証情報**を使って AWS を操作する。

### 1-6. 認証の考え方（いちばん大事）

| 方法 | 何か | 使い方 |
| --- | --- | --- |
| IAM ユーザー＋アクセスキー | 期限のない「合言葉」で CLI を使う、昔からの方法 | **使わない。** キーが漏れると不正利用され、高額請求の原因になる |
| **`aws login`** | ブラウザで AWS Builder ID にログインすると、**12時間で切れる一時的な鍵**が CLI に渡される | **これを使う** |

一時的な鍵なら、PC にずっと残る秘密がない。AI に操作させる場合も、鍵の期限が切れれば何もできなくなるので安全。

---

## 2. このアプリの構成案

学習用なので、一般公開ではなく「ローカルと同じように動く」ことを目標にした**最低限の構成**にする。講義の構成（EC2 1台＋RDS）に合わせている。

```
Mac ──── SSH / scp（22番, 自分の IP だけ）──┐
ブラウザ ─ HTTP（80番, 自分の IP だけ）──────┤
                                             ▼
VPC
├─ パブリックサブネット（AZ-a）
│    EC2 t3.micro（Amazon Linux 2023）
│      Nginx ─┬─ /      → dist/（React のビルド結果）
│             └─ /api/* → Spring Boot（localhost:8080）
│                              │ 5432（EC2 からだけ許可）
│                              ▼
└─ サブネット × 2（AZ-a / AZ-b）
     RDS db.t4g.micro（PostgreSQL, インターネットに公開しない）
```

### 2-1. 各部分の役割

| 部分 | 内容 |
| --- | --- |
| EC2 | 1台だけ。フロントもバックエンドもこの1台に載せる |
| Nginx | `/` で React のビルド結果（`dist/`）を返し、`/api/*` を Spring Boot（8080番）に転送する。ローカルの Vite の proxy（`frontend/vite.config.ts`）と同じ役割なので、フロントのコードは変えずに済み、CORS の設定もいらない |
| Spring Boot | ビルドした jar を `java -jar` で動かす。**systemd** に登録して常駐させる（EC2 を再起動しても自動で起動する） |
| user_data | EC2 の初回起動時に自動で実行するスクリプト。Java 25 と Nginx を入れる（Terraform の `aws_instance` に書く） |
| RDS | PostgreSQL（ローカルと同じ 18 系）。テーブルは Spring Boot の起動時に Flyway が自動で作る |
| セキュリティグループ | 入ってくる通信（インバウンド）：EC2 は 22番（SSH）と 80番（HTTP）を**自分の IP だけ**に開ける。RDS は 5432番を **EC2 からだけ**に開ける。8080番は外に開けない（Nginx 経由でだけ使う）<br>出ていく通信（アウトバウンド）：**すべて許可する**（EC2 が `dnf install` で Java・Nginx をダウンロードしたり、RDS に接続したりするため） |

- RDS は1台だけでも、**別々の AZ（アベイラビリティゾーン）にあるサブネットが2つ**必要（AWS の決まり）。`publicly_accessible = false` にして、インターネットからは接続できないようにする
- DB の接続先・ユーザー名・パスワードは、Spring Boot の環境変数（`SPRING_DATASOURCE_URL`・`SPRING_DATASOURCE_USERNAME`・`SPRING_DATASOURCE_PASSWORD`）で渡す。コードの変更はいらない
  - パスワードは Git に入れない `*.tfvars` で Terraform に渡し、EC2 の中では権限を絞った環境変数ファイル（systemd の `EnvironmentFile`）に置く
- 日本の連絡先で作ったプロジェクトは、**シドニー（`ap-southeast-2`）**に置かれる。日本から少し遠いが、学習用なら問題ない
- HTTPS にはしない（ドメインも取らない）。代わりに、接続元を自分の IP に限って、一般には公開しない
- 自宅の IP が変わると、SSH もブラウザもつながらなくなる。そのときは Terraform の変数（自分の IP）を変えて `apply` し直す
- **Terraform でセキュリティグループを作ると、アウトバウンドは何も許可されない状態になる**（コンソールで作ったときは「すべて許可」が初期値だが、Terraform はそれを消す）。`egress` のブロックを書き忘れると、EC2 から外に出られず、user_data の `dnf install` が失敗する

```hcl
egress {
  from_port   = 0
  to_port     = 0
  protocol    = "-1"          # すべてのプロトコル
  cidr_blocks = ["0.0.0.0/0"] # どこへでも出られる
}
```

### 2-2. デプロイ（アプリを EC2 に載せる）の流れ

ビルドは **Mac で、デプロイするときに1回だけ**行う。サイトを開くたびにビルドするわけではない。

```
【デプロイするとき（コードを変えたときだけ）】
Mac：npm run build      → frontend/dist/（HTML・JS・CSS）
     ./gradlew bootJar  → backend/build/libs/*.jar
        │ scp で EC2 に送る
        ▼
EC2：dist/ を置き換えて、Spring Boot を再起動する（systemctl restart）

【サイトを開くとき（何回でも）】
ブラウザ → Nginx が dist/ のファイルを返す ／ /api は起動したままの Spring Boot が答える
```

- SSH の鍵は Mac で `ssh-keygen` を使って作り、**公開鍵だけ**を Terraform（`aws_key_pair`）で AWS に登録する。秘密鍵は `~/.ssh/` に置き、リポジトリには入れない

### 2-3. 講義の構成との違い

| | 講義 | このアプリ | 理由 |
| --- | --- | --- | --- |
| リージョン | 東京（`ap-northeast-1`） | シドニー（`ap-southeast-2`） | 新しい AWS エクスペリエンスでは、リージョンを選べないため |
| EC2 のタイプ | t2.micro | **t3.micro** | t2 の次の世代で、同じ x86。少し安くて性能も上 |
| Java | 21 | **25** | `backend/build.gradle` で Java 25 を指定しているため |
| Node.js | EC2 に入れる（EC2 でビルドする） | **入れない**（Mac でビルドして送る） | このアプリの Vite 8・TypeScript 7 は新しい Node.js が必要。また、メモリ 1 GB の EC2 でビルドするとメモリ不足で失敗しやすい |
| 開けるポート | フロント・バックエンド・SSH を自分の IP だけに開ける | 80番（Nginx）と 22番（SSH）だけを自分の IP に開ける。8080番は開けない | Nginx が `/api` を Spring Boot に転送するので、ブラウザから 8080番に直接つなぐ必要がない |

### 2-4. 料金の目安

正確な額は AWS の料金ページで確認する。

| もの | 24時間動かした場合 / 月 | 1時間あたり |
| --- | --- | --- |
| EC2（t3.micro）＋ディスク | 約 $10〜11 | 約 $0.015 |
| RDS（db.t4g.micro）＋ストレージ 20 GB | 約 $20〜23 | 約 $0.03 |
| パブリック IPv4 アドレス（EC2 に1つ） | 約 $3.6 | 約 $0.005 |
| S3（state 置き場） | ほぼ $0 | ― |
| **合計** | **約 $35〜40** | **約 $0.05** |

- Free プランのうちは、無料クレジットから引かれる（アップグレードするまで請求されない）。クレジットの額・期限は AWS Settings の請求画面で確認する
- 課金されやすい落とし穴は **NAT Gateway（約 $45/月〜）**。この構成では使わない
- **使い終わったら `terraform destroy` で消す。** 使っている時間の分しかかからないので、1日 2〜3時間なら月に数ドルで済む。もう一度 `apply` すれば同じ環境に戻せる（state 用のバケットは消さずに残す）

### 2-5. RDS は「止める」のではなく「消す」

| | 止める（stop） | 削除する（`terraform destroy`） |
| --- | --- | --- |
| 料金 | インスタンスの料金は止まるが、**ストレージの料金は続く** | かからない |
| 自動で起動するか | **7日たつと自動で起動する**（AWS の決まり） | しない |
| データ | 残る | **消える**（作り直すと空の DB になり、テーブルは Flyway が作る） |

RDS は削除するときに「最後のバックアップ（final snapshot）」を残すのが初期設定で、残すとその料金がかかり続ける。Terraform では次のように書いて残さないようにする。

```hcl
resource "aws_db_instance" "main" {
  # ...
  skip_final_snapshot      = true  # 削除するときにバックアップを残さない
  deletion_protection      = false # 削除できないようにする保護をかけない
  delete_automated_backups = true  # 自動バックアップも一緒に消す
}
```

> 残したいデータがあるときは、消す前に手動でスナップショットを取る（その分の料金はかかる）。

---

## 3. 準備の手順

### Step 1. サインアップする（ブラウザ）

1. AWS のサインアップ画面から、AWS Builder ID（または Google・GitHub・Apple・Amazon のアカウント）で登録する
2. サインアップすると、プロジェクトが1つ自動で作られる

> **AWS Builder ID だけを作った状態との違い：** Builder ID は Amazon Q Developer や AWS Skill Builder などでも使う個人のプロフィール。AWS のサインアップまで済ませて、プロジェクトができていればデプロイに使える。コンソールにサインインでき、右上にプロジェクト名が出ていれば OK。

### Step 2. サインインを MFA で保護する（ブラウザ）

新しいエクスペリエンスにはルートユーザーがない。代わりに、**AWS Builder ID に MFA（多要素認証）を付ける**。

1. AWS Settings（settings.aws.com）を開く
2. 「Manage security and sign-in」→ AWS Builder ID のプロフィール →「Security」→「Register device」
3. Touch ID・パスキー・セキュリティキー、または認証アプリ（Google Authenticator など）を登録する
   - **MFA は2つ以上登録しておく。** すべての MFA を失うと、アカウントを復旧できない
4. Google・GitHub・Apple でサインアップした場合は、そちらのサービス側の2段階認証も有効にする

### Step 3. プロジェクトのリージョンとアカウント ID を確認する（ブラウザ）

1. AWS Settings →「Project」→ 自分のプロジェクト →「Overview」→「Additional Info」
2. 次の2つを控える
   - **Region**（日本の連絡先なら `ap-southeast-2`＝シドニー）
   - **AWS account ID**（12桁の番号）

> リージョンは連絡先の国で自動で決まり、**あとから変えられない。** リソースを作る前に、必ずここで確認する。

### Step 4. AWS CLI と Terraform をインストールする

```sh
# AWS CLI（v2）。aws login には 2.32.0 以降が必要
brew install awscli
aws --version            # aws-cli/2.32.0 以上なら OK

# Terraform（HashiCorp 公式の tap から入れる）
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
terraform version        # Terraform v1.x.x と出れば OK
```

### Step 5. CLI と AWS をつなぐ（aws login）

```sh
aws login --profile taskmanagement
```

1. ブラウザが開くので、AWS Builder ID でログインする
2. **プロジェクト名を選んで**ログインを完了する
3. プロファイルにリージョンを設定する（Step 3 で控えたもの）

```sh
aws configure set region ap-southeast-2 --profile taskmanagement
```

設定は `~/.aws/config` に保存される。**期限のない鍵は保存されない。**

```sh
# 動作確認：「今、どのアカウントを操作しているか」を表示する
aws sts get-caller-identity --profile taskmanagement
```

`Account` に Step 3 で控えた12桁の番号が出れば成功。

**毎回 `--profile` を付けないで済むようにする**

```sh
export AWS_PROFILE=taskmanagement   # このターミナルの中だけ有効
```

**鍵の期限**

- 一時的な鍵は **12時間**で切れる。切れたら、もう一度 `aws login --profile taskmanagement` を実行する
- 90日たつと、ブラウザでもう一度アクセスを許可する必要がある
- ブラウザの「Choose AWS sessions」の画面では、**プロファイルと同じプロジェクトのセッション**を選ぶ

### Step 6. Terraform から認証できるか確かめる

AWS の公式ドキュメントには「`aws login` の鍵は AWS CLI と AWS SDK 向けで、外部ツールでは使えない場合がある」と書かれている。Terraform で実際のリソースを作る前に、**読み取りだけの確認**をしておく。

確認用に、空のフォルダで次の `main.tf` を作る（何も作らず、今のアカウント ID を読むだけ）。

```hcl
provider "aws" {
  region = "ap-southeast-2" # プロジェクトのリージョン
}

data "aws_caller_identity" "current" {}

output "account_id" {
  value = data.aws_caller_identity.current.account_id
}
```

```sh
terraform init
terraform plan   # account_id に12桁の番号が出れば OK
```

**認証エラーになったとき：** CLI が持っている一時的な鍵を環境変数に書き出し、Terraform に渡す。

```sh
eval "$(aws configure export-credentials --profile taskmanagement --format env)"
terraform plan
```

この環境変数の鍵も12時間で切れる。切れたら `aws login` と、この `eval` をもう一度実行する。

### Step 7. 使いすぎ対策を設定する（ブラウザ）

- **Free プランのうち：** アップグレードするまで請求は発生しない。無料クレジットの残りを AWS Settings の請求画面でときどき確認する
- **Paid プランにアップグレードしたら：** すぐに **spend limit（月の上限額）**を設定する
  1. AWS Settings →「Billing」→「Cost by project」→「Spend limit」→「Set limit」
  2. 最低額は $20（または見込みの利用額の大きいほう）
  3. 上限の 50%・75%・90% で通知が届く。上限に近づくと新しいリソースが作れなくなり、上限に達すると**プロジェクトが一時停止する**（データは残る）
  4. 一時停止のまま90日たつと、プロジェクトのデータは削除される。通知が来たら、上限を上げるか `terraform destroy` する

> advanced features を有効にすると spend limit がなくなり、元にも戻せない。このアプリでは有効にしない。

### Step 8. Terraform の state 置き場（S3）を作る（CLI）

state ファイルは、PC ではなく S3 に置く。PC が壊れても失われず、AI と自分が別々に実行しても**ロック**で衝突を防げる。

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGION=$(aws configure get region)
BUCKET=taskmanagement-tfstate-$ACCOUNT_ID   # バケット名は世界で一意にする必要がある

aws s3api create-bucket \
  --bucket "$BUCKET" \
  --region "$REGION" \
  --create-bucket-configuration LocationConstraint="$REGION"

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
    region       = "ap-southeast-2"
    use_lockfile = true   # S3 だけでロックする（Terraform 1.10 以降）
  }
}
```

> このリポジトリでは、アカウント ID 入りのバケット名を公開しないよう、`bucket` の行だけを Git に入れない `infra/backend.hcl` に分けている（見本は `infra/backend.hcl.example`）。初期化は `terraform init -backend-config=backend.hcl` で行う。

> この state 用バケットだけは Terraform の外で作る。Terraform 自身の state を置く場所を、Terraform で作ることはできないため（「鶏と卵」の問題）。

### Step 9. AI（Claude Code）に安全に操作させる設定

1. **Claude Code を起動する前に** `aws login --profile taskmanagement` と `export AWS_PROFILE=taskmanagement` を済ませておく
   - ブラウザでのログインは自分で行う。AI に鍵を渡したり、チャットに貼ったりしない
2. **危険なコマンドは必ず人が承認する**ようにする（`.claude/settings.json` の permissions に設定する）
   - `ask`（毎回確認）：`terraform apply`、`terraform destroy`、`aws ... delete-*`、`aws ... terminate-*`（EC2 の削除など）、`aws s3 rm`・`aws s3 rb`（S3 のファイル・バケットの削除）
   - `deny`（禁止）：`aws iam create-access-key`・`aws iam create-user`・`aws iam create-login-profile` など、期限のない鍵やユーザーを作るコマンド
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
| ① | `infra/` に Terraform の土台を作る（backend 設定、VPC・サブネット・インターネットゲートウェイ・セキュリティグループ） |
| ② | EC2 を作る（キーペアの登録、user_data で Java 25・Nginx を入れる）。SSH で接続できることを確認する |
| ③ | RDS を作り、EC2 から接続できることを確認する |
| ④ | Mac でビルドした jar と dist/ を EC2 に送り、Nginx の設定・systemd の登録をして、ブラウザで動くことを確認する |
| ⑤ | デプロイ手順を README にまとめる（destroy の手順も） |

---

## 5. よくあるつまずき

| 症状 | 原因と対処 |
| --- | --- |
| `aws: error: argument command: Invalid choice ... login` | AWS CLI が古い → `brew upgrade awscli`（2.32.0 以降にする） |
| `Unable to locate credentials` | プロファイルを指定していない → `export AWS_PROFILE=taskmanagement` |
| `ExpiredToken` / 鍵の期限切れのエラー | 12時間たった → `aws login --profile taskmanagement` |
| 違うプロジェクトのアカウント ID が出る | ブラウザで別のプロジェクトのセッションを選んだ → `aws login` をやり直し、正しいプロジェクトを選ぶ |
| Terraform だけ認証エラーになる | Step 6 の `aws configure export-credentials` で鍵を環境変数に渡す |
| リージョンが違うというエラー・リソースが見つからない | プロファイルや Terraform のリージョンが、プロジェクトのリージョンと違う → Step 3 で確認したリージョンに合わせる |
| `BucketAlreadyExists` | S3 のバケット名は世界で一意 → アカウント ID などを付ける |
| リソースが作れない・プロジェクトが止まった | spend limit に近づいた／達した → AWS Settings で上限を確認する |
| SSH やブラウザで EC2 につながらなくなった | 自宅の IP が変わった → セキュリティグループに登録している IP を今の IP に変えて `terraform apply` |
| ブラウザで `502 Bad Gateway` が出る | Nginx は動いているが、Spring Boot が動いていない → EC2 で `systemctl status` やログ（`journalctl`）を確認する |
| Spring Boot が DB につながらない | RDS の接続先・パスワードの環境変数の誤り、または RDS のセキュリティグループで EC2 からの 5432番を許可していない |
| `Error acquiring the state lock` | 別の場所で Terraform を実行中、または前回の実行が中断した → 実行中でないことを確かめてから `terraform force-unlock <ID>` |

## 6. 用語

- **IaC**：インフラをコードで管理すること
- **AWS Builder ID**：AWS の個人プロフィール。新しい AWS エクスペリエンスでは、アカウントの持ち主になる
- **プロジェクト**：リソースをまとめる単位。中に AWS アカウントが1つ入っている
- **spend limit**：プロジェクトごとの月の上限額。上限に達するとプロジェクトが一時停止する
- **state**：Terraform が「作ったもの」を覚えておく台帳
- **plan / apply / destroy**：差分の確認 / 反映 / 全部削除
- **MFA**：パスワードに加えて、スマホなどでも本人確認すること
- **リージョン**：AWS の地域（シドニー＝`ap-southeast-2`、東京＝`ap-northeast-1`）
- **EC2**：AWS で借りる仮想サーバー
- **Nginx**：Web サーバー。ファイルを返したり、リクエストを別のサーバーに転送（リバースプロキシ）したりする
- **systemd**：Linux でプログラムを常駐させ、自動で起動する仕組み
- **user_data**：EC2 の初回起動時に自動で実行するスクリプト
- **セキュリティグループ**：EC2・RDS ごとに「どこから・どのポートで」接続を受け付けるかを決めるファイアウォール

## 参考

- [Compare sign-up options（新しい AWS エクスペリエンスと従来の方式の違い）](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html)
- [Connect an AI coding tool（aws login と鍵の期限）](https://docs.aws.amazon.com/accounts/latest/reference/connect-ai-coding-tool.html)
- [Sign in using the AWS CLI](https://docs.aws.amazon.com/accounts/latest/reference/sign-in-new.html)
- [Supported services（使えるサービスの一覧）](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)
- [AWS Regions for your projects（リージョンとアカウント ID の確認）](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)
- [Manage MFA in AWS Settings](https://docs.aws.amazon.com/accounts/latest/reference/register-mfa-devices.html)
- [Create a spend limit](https://docs.aws.amazon.com/accounts/latest/reference/create-spend-limit.html)
- [Activate advanced features](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.html)
