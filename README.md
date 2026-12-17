# TaskManagement

RaiseTech AIコースのカリキュラムの一環として作成する、Trello風のタスク管理アプリケーションです。
PCのブラウザで動作します。

## 目的

- RaiseTech AIコースのカリキュラムに沿って、AI（Claude Code）を活用した開発の進め方を学ぶ
- Gitによるバージョン管理を実践する
- タスク管理アプリの作成を通して、設計から実装までの流れを経験する

## 機能

要件定義書の「必須」の機能と、「任意」の機能のうちサブタスクの追加（F-21）・完了と未完了の切り替え（F-22）・内容の書き換え（F-26）・削除（F-23）・進み具合の表示（F-24）を実装しています。詳しくは [要件定義書](docs/requirements.md) を参照してください。

- 「未着手」「進行中」「完了」の3列のボード
- カードの追加・編集・削除
- カードへの説明文・期限・優先度の設定（任意）
- ドラッグ&ドロップでのカードの列移動・列内の並べ替え
- カードの詳細画面でのサブタスクの追加・完了と未完了の切り替え・内容の書き換え・削除
- ボード上のカードへのサブタスクの進み具合（例：1/3）の表示
- DBへの自動保存（再読み込みや再起動をしてもデータが残る）

※ カリキュラムの進行に合わせて追加・変更します。

## 使用技術

- フロントエンド：React（TypeScript、Vite、dnd-kit）
- バックエンド：Java / Spring Boot（Gradle、Spring Data JPA）
- DB：PostgreSQL（Docker Compose で起動）
- インフラ：AWS（EC2・RDS）、Terraform
- Git / GitHub
- Claude Code

## ディレクトリ構成

```
TaskManagement/
├── README.md
├── .claude/
│   └── skills/
│       └── quality-check/  # 品質チェックのスキル（Claude Code で /quality-check）
├── compose.yaml          # 開発用 PostgreSQL の設定（Docker Compose）
├── backend/              # バックエンド（Spring Boot）
│   └── config/           # 静的解析（Checkstyle・SpotBugs）の設定
├── frontend/             # フロントエンド（React + TypeScript + Vite）
├── infra/                # AWS の構成（Terraform）
├── deploy/               # EC2 に置く設定ファイル（Nginx・systemd・環境変数のひな形）
├── mockup/               # 画面イメージ確認用のモックアップ（index.html をブラウザで開く）
└── docs/
    ├── requirements.md   # 要件定義書（概要）
    ├── usecases.md       # ユースケース
    ├── screens.md        # 画面設計
    ├── database.md       # データベース設計
    ├── acceptance.md     # 受け入れ基準
    ├── spec.md           # 詳細仕様メモ
    └── infrastructure.md # インフラ構成書（AWS）
```

## バックエンドの起動方法

次のものが必要です。

- Java 25（JDK）
- Docker Desktop（PostgreSQL をコンテナで動かすため）

Gradle は同梱の Gradle Wrapper（`./gradlew`）を使うため、別途インストールは不要です。

### 1. DB（PostgreSQL）を起動する

Docker Desktop を起動してから、リポジトリ直下で実行します。

```sh
docker compose up -d
```

`docker compose ps` で `healthy` と表示されれば準備完了です。

### 2. バックエンドを起動する

```sh
cd backend
./gradlew bootRun
```

起動後、`http://localhost:8080/actuator/health` にアクセスして `{"status":"UP",…}` が返れば動作しています（Spring Boot Actuator の機能。DB につながっていないと `DOWN` になります）。

`./gradlew bootRun` で起動すると、開発用の設定（`application-dev.properties`。実行した SQL をログに出すなど）も読み込まれます。

起動時に Flyway が `backend/src/main/resources/db/migration` の SQL を順に実行して、`tasks`（カード）と `subtasks`（サブタスク）のテーブルを作ります。テーブルを変えるときは、既存のファイルは書き換えず、`V3__内容.sql` のように新しいファイルを足します。テーブルの中身は次のコマンドで確認できます。

```sh
docker compose exec db psql -U taskmanagement -c '\d tasks'
```

### 3. サンプルデータを入れて API を確認する

バックエンドを起動して `tasks`・`subtasks` テーブルができたあと、リポジトリ直下で次を実行するとサンプルのカードとサブタスクが入ります。
`tasks`・`subtasks` テーブルを空にしてから入れ直すので、手で追加したカードとサブタスクは消えます。

```sh
docker compose exec -T db psql -U taskmanagement -d taskmanagement < backend/src/main/resources/db/sample-data.sql
```

カード・サブタスクの API は次のとおりです。エラー（400・404）のときは、理由を ProblemDetail（RFC 9457）の形で返します（例：`{"status":400,"detail":"タイトルを入力してください",…}`）。

| メソッド・URL | 内容 |
| --- | --- |
| `GET /api/tasks` | すべてのカードを並び順（position → id）で返す。各カードの `subtasks` に、サブタスクを追加した順で入れる |
| `GET /api/tasks/{id}` | 指定した id のカードを返す。存在しなければ 404 |
| `POST /api/tasks` | カードを指定した列の一番下に追加し、201 で作ったカードを返す。入力が正しくなければ 400 |
| `PUT /api/tasks/{id}` | カードのタイトル・説明文・期限・優先度を更新する。4項目をまとめて送り、null で解除する。入力が正しくなければ 400、存在しなければ 404 |
| `PUT /api/tasks/{id}/position` | カードを指定した列の指定した位置（0 始まり）へ移動し、すべてのカードを返す。入力が正しくなければ 400、存在しなければ 404 |
| `DELETE /api/tasks/{id}` | カードを削除し、204（本文なし）を返す。カードのサブタスクも削除し、同じ列の残りのカードの並び順は詰める。存在しなければ 404 |
| `POST /api/tasks/{taskId}/subtasks` | カードにサブタスクを未完了で追加し、201 で作ったサブタスクを返す。入力が正しくなければ 400、カードが存在しなければ 404 |
| `PUT /api/tasks/{taskId}/subtasks/{id}` | サブタスクの内容と完了したか（`done`）を更新する。2項目をまとめて送る。入力が正しくなければ 400、カードかサブタスクが存在しなければ 404（別のカードのサブタスクも 404） |
| `DELETE /api/tasks/{taskId}/subtasks/{id}` | サブタスクを削除し、204（本文なし）を返す。カードかサブタスクが存在しなければ 404（別のカードのサブタスクも 404） |

```sh
curl http://localhost:8080/api/tasks
curl http://localhost:8080/api/tasks/1
curl -X POST http://localhost:8080/api/tasks -H 'Content-Type: application/json' -d '{"title":"資料を作る","status":"todo"}'
curl -X PUT http://localhost:8080/api/tasks/1 -H 'Content-Type: application/json' -d '{"title":"資料を作る","description":null,"dueDate":"2026-11-20","priority":"high"}'
curl -X PUT http://localhost:8080/api/tasks/1/position -H 'Content-Type: application/json' -d '{"status":"in_progress","index":0}'
curl -X DELETE http://localhost:8080/api/tasks/1
curl -X POST http://localhost:8080/api/tasks/1/subtasks -H 'Content-Type: application/json' -d '{"title":"構成を考える"}'
```

### 4. DB を停止する

```sh
docker compose down      # 停止（データは残る）
docker compose down -v   # 停止してデータも削除する
```

### テスト・チェックの実行

テストでは Testcontainers がテスト用の PostgreSQL を自動で起動します。Docker Desktop を起動した状態で実行してください（`docker compose up` は不要です）。

```sh
cd backend
./gradlew test    # テストだけ
./gradlew check   # テスト＋静的解析（Checkstyle・SpotBugs）
```

静的解析は、フロントエンドの lint にあたるものです。指摘が1件でもあると失敗します。

- Checkstyle：コードの書き方（import・名前の付け方・`{ }` の付け忘れなど）をチェックする。ルールは `backend/config/checkstyle/checkstyle.xml`
- SpotBugs：バグになりやすい書き方（null の扱いなど）を見つける。誤検知として除外するものは `backend/config/spotbugs/exclude.xml`

結果は `backend/build/reports/checkstyle/` と `backend/build/reports/spotbugs/` に HTML で出ます。

## フロントエンドの起動方法

次のものが必要です。

- Node.js（v22.12 以上）

### 1. バックエンドを起動する

先に「バックエンドの起動方法」の手順で DB とバックエンドを起動しておきます。画面に表示するカードがほしいときは、サンプルデータも入れておきます。

### 2. フロントエンドを起動する

```sh
cd frontend
npm install   # 初回だけ
npm run dev
```

`http://localhost:5173` を開くと、カードが「未着手」「進行中」「完了」の3列に表示されます。
バックエンドが動いていないときは「データを読み込めませんでした」と表示されます。

開発サーバーは `/api` から始まるリクエストを `http://localhost:8080`（バックエンド）へ転送します（`frontend/vite.config.ts` の `server.proxy`）。そのため、バックエンドに CORS の設定はしていません。

### チェック・テスト・ビルド

```sh
cd frontend
npm run lint        # コードの書き方のチェック（oxlint。設定は .oxlintrc.json）
npm run typecheck   # 型チェック（TypeScript）
npm run test        # 単体テスト・コンポーネントのテスト（Vitest・React Testing Library）
npm run check       # lint・型チェック・テストをまとめて実行
npm run build       # 型チェックと本番用のビルド（dist/ に出力）
```

## AWS へのデプロイ

AWS の EC2 1台と RDS 1台で動かします。一般には公開せず、自分の IP アドレスからだけ使えるようにします。構成は [インフラ構成書](docs/infrastructure.md) を参照してください。

インフラは `infra/` の Terraform で作り、アプリは Mac でビルドしてから EC2 に送ります。料金を抑えるため、**使い終わったら `terraform destroy` で削除します**（RDS のデータも消えます）。

### 必要なもの

- AWS アカウント（新しい AWS エクスペリエンス。リージョンは `ap-southeast-2`）
- AWS CLI v2（2.32.0 以上）・Terraform（1.11 以上）：`brew install awscli`、`brew install hashicorp/tap/terraform`
- Java 25・Node.js（v22.12 以上）：Mac でビルドするため（ローカルで動かすときと同じ）

### 1. 準備（最初の1回だけ）

**AWS CLI の認証**

```sh
aws login --profile taskmanagement     # ブラウザが開くので、ログインしてプロジェクトを選ぶ
aws configure set region ap-southeast-2 --profile taskmanagement
export AWS_PROFILE=taskmanagement      # このターミナルの中だけ有効
aws sts get-caller-identity            # 自分のアカウント ID が表示されれば OK
```

認証は12時間で切れます。切れたら `aws login --profile taskmanagement` をもう一度実行します。

**Terraform の state 置き場（S3 バケット）を作る**

```sh
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
BUCKET=taskmanagement-tfstate-$ACCOUNT_ID

aws s3api create-bucket --bucket "$BUCKET" --region ap-southeast-2 \
  --create-bucket-configuration LocationConstraint=ap-southeast-2
aws s3api put-bucket-versioning --bucket "$BUCKET" \
  --versioning-configuration Status=Enabled
aws s3api put-public-access-block --bucket "$BUCKET" \
  --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

このバケットは `terraform destroy` では消えません。削除せずに使い続けます。

**SSH の鍵を作る**

```sh
ssh-keygen -t ed25519 -f ~/.ssh/taskmanagement-ec2 -C taskmanagement-ec2
ssh-add --apple-use-keychain ~/.ssh/taskmanagement-ec2   # 以降の ssh・scp で -i を付けずに済む
```

**Terraform の設定ファイルを作る**（どちらも Git には入りません）

```sh
cd infra
cp backend.hcl.example backend.hcl                  # bucket を上で作ったバケット名に書き換える
cp terraform.tfvars.example terraform.tfvars        # my_ip_cidr と db_password を書き換える
```

- `my_ip_cidr`：自分の IP アドレスの末尾に `/32` を付けたもの。IP は `curl -s https://checkip.amazonaws.com` で調べる
- `db_password`：RDS のパスワード（12文字以上）。`openssl rand -base64 24 | tr -d '/+=@"'` で作る

### 2. インフラを作る

`infra/` で実行します。

```sh
terraform init -backend-config=backend.hcl   # 最初の1回と、backend やプロバイダを変えたとき
terraform plan                               # 作るものを確認する（AWS は変わらない）
terraform apply                              # 内容を確認して yes を入力する（RDS の作成に10分ほどかかる）
```

作り終わると、EC2 の IP アドレス（`ec2_public_ip`）や RDS の接続先（`rds_endpoint`）が表示されます。あとから `terraform output` でも確認できます。

EC2 は初回起動時に、Java と Nginx を自動で入れます（user_data）。終わるまで数分待ちます。

```sh
ssh ec2-user@$(terraform output -raw ec2_public_ip) 'cloud-init status --wait'   # status: done と出れば OK
```

初めて接続するときは、接続先を信頼するか聞かれるので `yes` を入力します。

### 3. アプリを載せる

ここからはリポジトリ直下で実行します。

```sh
EC2_IP=$(terraform -chdir=infra output -raw ec2_public_ip)
RDS_HOST=$(terraform -chdir=infra output -raw rds_endpoint)
```

**ビルドして EC2 に送る**

```sh
(cd frontend && npm ci && npm run build)   # frontend/dist/ に出力
(cd backend && ./gradlew bootJar)          # backend/build/libs/ に jar を出力

scp -r frontend/dist ec2-user@$EC2_IP:/opt/app/dist
scp backend/build/libs/taskmanagement-0.0.1-SNAPSHOT.jar ec2-user@$EC2_IP:/opt/app/app.jar
```

**DB の接続先とパスワードを EC2 に置く**

`terraform.tfvars` のパスワードを読んで、EC2 の `/etc/taskmanagement/app.env`（root だけが読める権限）に書きます。パスワードは画面に表示しません。

```sh
DB_PASSWORD=$(sed -n 's/^db_password *= *"\(.*\)"$/\1/p' infra/terraform.tfvars)
printf 'SPRING_DATASOURCE_URL=jdbc:postgresql://%s:5432/taskmanagement?sslmode=require\nSPRING_DATASOURCE_USERNAME=taskmanagement\nSPRING_DATASOURCE_PASSWORD=%s\n' "$RDS_HOST" "$DB_PASSWORD" \
  | ssh ec2-user@$EC2_IP 'sudo mkdir -p /etc/taskmanagement && sudo sh -c "umask 077 && cat > /etc/taskmanagement/app.env"'
unset DB_PASSWORD
```

**Nginx と systemd を設定して起動する**

```sh
scp deploy/nginx/taskmanagement.conf deploy/systemd/taskmanagement.service ec2-user@$EC2_IP:/tmp/
ssh ec2-user@$EC2_IP '
  sudo install -m 644 /tmp/taskmanagement.conf /etc/nginx/conf.d/taskmanagement.conf &&
  sudo install -m 644 /tmp/taskmanagement.service /etc/systemd/system/taskmanagement.service &&
  sudo nginx -t && sudo systemctl reload nginx &&
  sudo systemctl daemon-reload && sudo systemctl enable --now taskmanagement'
```

起動すると、Flyway が空の RDS にテーブルを作ります。

**動作を確認する**

Spring Boot の起動には少し時間がかかります。30秒ほど待ってから確認します。

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://$EC2_IP/api/tasks   # 200 と出れば OK
```

ブラウザで `http://<EC2 の IP アドレス>/` を開くと、ボードが表示されます。

### コードを変えたとき（再デプロイ）

ビルドし直して、`dist/` と jar を置き換え、Spring Boot を再起動します。

```sh
(cd frontend && npm run build)
(cd backend && ./gradlew bootJar)

ssh ec2-user@$EC2_IP 'rm -rf /opt/app/dist'
scp -r frontend/dist ec2-user@$EC2_IP:/opt/app/dist
scp backend/build/libs/taskmanagement-0.0.1-SNAPSHOT.jar ec2-user@$EC2_IP:/opt/app/app.jar
ssh ec2-user@$EC2_IP 'sudo systemctl restart taskmanagement'
```

`deploy/` の設定ファイルを変えたときは、「Nginx と systemd を設定して起動する」をもう一度実行します。

### 自分の IP アドレスが変わったとき

SSH もブラウザもつながらなくなります。`infra/terraform.tfvars` の `my_ip_cidr` を今の IP に書き換えて、`infra/` で `terraform apply` します（セキュリティグループの設定だけが変わります）。

### 使い終わったら削除する

`infra/` で実行します。

```sh
terraform destroy   # 削除するものを確認して yes を入力する
```

- EC2・RDS・ネットワークがすべて削除されます。**RDS のデータも消えます**（バックアップは残しません）
- state 用の S3 バケットと、手元の `backend.hcl`・`terraform.tfvars`・SSH の鍵は残ります

もう一度使うときは、「2. インフラを作る」と「3. アプリを載せる」をやり直します。EC2 の IP アドレスと RDS の接続先は作り直すたびに変わり、DB は空になります。
以前と同じ IP アドレスが割り当てられて、SSH で `REMOTE HOST IDENTIFICATION HAS CHANGED` と出たときは、`ssh-keygen -R <IP アドレス>` で古い記録を消してから接続し直します。

### うまく動かないとき

| 症状 | 確認すること |
| --- | --- |
| `ExpiredToken` など、AWS の認証エラーが出る | 認証の期限（12時間）が切れた → `aws login --profile taskmanagement` |
| `Error acquiring the state lock` | 別の場所で Terraform を実行中か、前回の実行が中断した → 実行中でないことを確かめてから `terraform force-unlock <ID>` |
| ブラウザで `502 Bad Gateway` が出る | Spring Boot が起動していない → `ssh ec2-user@$EC2_IP 'systemctl status taskmanagement; journalctl -u taskmanagement -n 50'` |
| Spring Boot が DB につながらない | `/etc/taskmanagement/app.env` の接続先・パスワード → 「DB の接続先とパスワードを EC2 に置く」をやり直して、Spring Boot を再起動する |
| SSH やブラウザがつながらない | 自分の IP アドレスが変わった → 「自分の IP アドレスが変わったとき」 |
