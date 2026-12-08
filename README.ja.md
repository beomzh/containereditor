# <img src="public/logo.svg" alt="" width="40" align="top"> Container Editor

[English](README.md) | [한국어](README.ko.md) | [简体中文](README.zh-CN.md) | 日本語

**Dockerfile / Containerfile** を作成・編集し、検査し、できあがるイメージを確認してビルドします。Web とコマンドラインの両方で使え、外部パッケージは `yaml` 1 つだけです。 **Kubernetes YAML** の編集と、Dockerfile との照合もできます。

## クイックスタート

Docker がインストールされ起動していれば使えます。Linux、macOS、Windows で同じコマンドです。

### 1. エディターを用意する (一度だけ)

```bash
docker build -t containereditor https://github.com/beomzh/containereditor.git#main
```

1 分ほどかかります。ダウンロードや clone は不要です。

### 2. 起動する

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 containereditor
```

このターミナルは開いたままにします。`Ctrl+C` で終了します。

### 3. ブラウザーで開く

**http://localhost:4173/?lang=ja** にアクセスすると、サンプルの Dockerfile が入っています。

- **開く** で自分の Dockerfile を読み込むか、中央に直接書きます。
- **① イメージ確認** で `FROM` のイメージが存在するか分かります。
- 右側でイメージの仕上がりを確認します。
- **保存** でファイルをダウンロードします。

### うまくいかないとき

| 表示されるメッセージ | 対処 |
|---|---|
| `Cannot connect to the Docker daemon` | Docker を起動します。Linux で `permission denied` なら `sudo docker …` |
| `port is already allocated` / `address already in use` | 別のポートを使います: `-p 127.0.0.1:8080:4173` とし http://localhost:8080 を開く |
| ページが開かない | 手順 2 のターミナルが実行中か確認 |

## 使い方

1. 上部で **Dockerfile** か **Kubernetes** を選びます。
2. **新規作成**でテンプレートを選ぶか、**開く**やドロップでファイルを読み込みます。
3. 左のフォームで値を変える (見出しを押すと開きます) か、中央に直接入力します。すぐに同期します。
4. エディター下の指摘を読みます。項目を押すと該当行へ移動します。
5. **イメージ確認**でイメージとタグの有無を調べます。問い合わせ中の項目には回転アイコンが出ます。
6. **保存**でダウンロードします。

**「linux/amd64 用のイメージがありません」** は、イメージはあるが他のプラットフォーム用のみという意味です。`mcr.microsoft.com/windows/nanoserver` などの Windows イメージは `windows/amd64` が必要です。メッセージ下の**プラットフォーム変更**ボタンか上部の一覧を使ってください。

エディターの**ヘルプ**ボタンにも同じ説明があり、`containereditor help --lang ja` は全コマンド・オプション・環境変数を表示します。

## 任意: 手元のフォルダーのファイルを扱う

現在のフォルダーの `Dockerfile` を検査:

```bash
docker run --rm -v "$PWD:/work" containereditor validate --lang ja
```

**エディターからビルドする。** Linux:

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 \
  -v "$PWD:/work" --user "$(id -u):$(id -g)" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  containereditor serve --allow-build --lang ja
```

Docker Desktop の macOS・Windows (PowerShell は 1 行にして `${PWD}` を使う):

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 -v "$PWD:/work" -v /var/run/docker.sock:/var/run/docker.sock --group-add 0 containereditor serve --allow-build --lang ja
```

表示された URL を `#token=…` まで丸ごと開き、**② ビルド** タブを使います。出力は **ローカルイメージ** か **イメージファイル (.tar)** を選んでください。

> **Docker ソケットはホスト全体を操作できます。** ビルド時だけマウントし、信頼できるファイルのみビルドしてください。`-p` の `127.0.0.1:` を外すと同じネットワークの他の人がアクセスできます。

## Podman で始める

同じイメージを Podman でも使えます。アクセス先は上と同じです。

```bash
podman build -t containereditor https://github.com/beomzh/containereditor.git#main
```

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 containereditor serve --lang ja
```

**現在のフォルダーのファイルを検査** (rootless)。`:Z` は SELinux 用です。ホームではなくプロジェクトのフォルダーで実行してください:

```bash
podman run --rm --userns=keep-id --user "$(id -u):$(id -g)" -v "$PWD:/work:Z" containereditor validate --lang ja
```

**IP が変わるサーバーで常時起動する。** 表示された URL の `SERVER-IP` を置き換えて開きます: パスワードは自分の値に変え、`admin` でサインインします。

```bash
podman run -d --restart=always --init --name containereditor -p 4173:4173 \
  -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --lang ja
```

```bash
podman logs containereditor
```

再起動後も自動で起動するには `systemctl --user enable podman-restart` と `loginctl enable-linger "$USER"` を実行します。`firewalld` を使う場合は `sudo firewall-cmd --add-port=4173/tcp` でポートを開けます。

Podman ではこのコンテナー内でイメージをビルドできません。ビルドするには npm でインストールし `containereditor build --engine podman` を使ってください。

## Compose で動かす

compose ファイルは**既定で他のコンピューターに公開します** (ポート 4173、平文の HTTP)。起動前に `.env` で `CONTAINEREDITOR_PASSWORD` を指定してください。指定がないと起動しません。このマシンだけで使う場合は `EDITOR_BIND=127.0.0.1` と `EDITOR_SERVE_ARGS=" "` を指定します。

**更新後は先に `down` してください。** `up -d --build` だけでは新しいイメージは作られますが、古いコンテナがそのまま動き続けます。名前の横のバージョン (ホバーで起動時刻) で実際に動いているものを確認できます:

```bash
podman-compose -f podman-compose.yaml down
```

```bash
podman-compose -f podman-compose.yaml up -d --build
```

Docker 用と Podman 用の compose ファイルは `deploy/compose/` にあります。リポジトリを取得して実行します:

```bash
git clone https://github.com/beomzh/containereditor.git && cd containereditor/deploy/compose
```

```bash
cp env.example .env
```

Docker:

```bash
docker compose -f docker-compose.yaml up -d --build
```

Podman (`podman-compose` / `podman compose`):

```bash
podman compose -f podman-compose.yaml up -d --build
```

`aardvark-dns ... Address already in use` はホストが独自の DNS サーバーを動かしていることを示します。Podman 用ファイルは既定のネットワークを使って回避します。古いファイルでこのエラーが出た場合は `down` してから更新し、起動し直してください。

http://localhost:4173 を開きます。アドレスとトークンはログにあります (Podman は `podman` と Podman 用ファイル):

```bash
docker compose -f docker-compose.yaml logs
```

設定は `.env` に書きます (各行に説明があります): 言語、レジストリ、他のコンピューターからのアクセス、トークン。他のコンピューターから使う場合は `CONTAINEREDITOR_PASSWORD` を指定します。 ログインファイルやプライベート CA は `config/` に置きます。エディターはユーザー 1000 で動くため、読めるようにしてください:

```bash
sudo chown 1000 config/auth.json            # Docker on Linux, rootful Podman
podman unshare chown 1000 config/auth.json  # rootless Podman
```

停止は `up -d --build` の代わりに `down` です。Web で追加したレジストリは `down -v` するまで `registry-data` ボリュームに残ります。

## サーバー上のファイル

`--allow-files` で起動すると、**サーバーファイル**ボタンでサーバーの 1 つのフォルダー (`--workspace`、コンテナーでは `/work`) の Dockerfile と YAML/JSON を開き、保存し、ダウンロードできます。そこにフォルダーをマウントしてください。エディターはユーザー 1000 で動くため、先に権限を与えます:

```bash
mkdir -p work && sudo chown -R 1000:1000 work
```

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/work:/work:Z" containereditor serve --allow-any-ip --allow-files
```

compose は `deploy/compose/work` (または `EDITOR_WORK_DIR`) をマウントします。`EDITOR_SERVE_ARGS` に `--allow-files` を追加してください。フォルダー直下のファイルのみ表示し、シンボリックリンクは追わず、置き換える前に確認します。上部の**開く**と**保存**は引き続き手元のコンピューターを使います。

**パネル:** エディター両側のバーをドラッグして左右のパネル幅を変え、`‹` `›` で折りたたみ、バーのダブルクリックで元に戻します。

## 環境変数

設定は環境変数で行います。コマンドの前に置くか、コンテナーでは**イメージ名の前に** `-e` で指定します:

```bash
CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor serve
podman run --rm --init -p 127.0.0.1:4173:4173 -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor
```

イメージ名の後ろは環境変数ではなくエディターの引数になります。`containereditor serve set ENV X=Y` のような指定は案内を表示して拒否します。

| 変数 | 意味 |
|---|---|
| `CONTAINEREDITOR_REGISTRIES` | 追加で接続するレジストリホスト、カンマ区切り (`host` または `host:port`) |
| `CONTAINEREDITOR_AUTH_FILE` | `podman login --authfile` で作るログインファイル |
| `CONTAINEREDITOR_REGISTRY_FILE` | Web で追加したレジストリを保存するファイル |
| `CONTAINEREDITOR_ADMIN_TOKEN` | レジストリ管理者トークンを固定 (16 文字以上) |
| `CONTAINEREDITOR_USER` | サインインのユーザー名 (既定 `admin`) |
| `CONTAINEREDITOR_PASSWORD` | サインインのパスワード 8 文字以上 (リモート時は必須) |
| `NODE_EXTRA_CA_CERTS` | プライベート CA の PEM ファイル |
| `CONTAINEREDITOR_LANG` | 既定の言語: `en`、`ko`、`zh`、`ja` |
| `CONTAINEREDITOR_LOG_FILE` | ログをこのファイルにも記録 (既定は無効) |
| `CONTAINEREDITOR_LOG_MAX_SIZE` | このサイズでログファイルを切り替え (既定 10m) |
| `CONTAINEREDITOR_LOG_MAX_FILES` | 残す過去ログの数 (既定 5) |

### ログ

エディターはイメージ確認、レジストリの追加と削除 (接続元アドレスを含む)、拒否した管理者トークン、ビルド、エラーを記録します。パスワードとトークンは記録しません。ファイルを指定すると保存され、サイズで切り替わり (`editor.log` → `editor.log.1` …)、所有者のみ読めます。

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_LOG_FILE=/data/logs/containereditor.log \
  containereditor serve --allow-any-ip
```

compose はすでに `/data/logs/containereditor.log` に記録し (10 MB、過去 5 ファイル)、コンソールログも制限します。読み方:

```bash
podman exec containereditor tail -f /data/logs/containereditor.log
```

```bash
cd deploy/compose && podman-compose -f podman-compose.yaml exec containereditor tail -f /data/logs/containereditor.log
```

## Docker を使わない場合 (npm)

Node.js 22 以上が必要です。

```bash
npm install -g github:beomzh/containereditor#v0.11.0
```

```bash
containereditor serve --lang ja
```

その後 http://localhost:4173 を開きます。他のコマンドは[コマンドライン](#コマンドライン)を参照してください。

## 他のコンピューターから使う

既定では実行しているマシンからのみ開けます。

**SSH トンネル** (設定変更なし、暗号化)。手元のコンピューターで実行し、http://localhost:4173 を開きます:

```bash
ssh -N -L 4173:localhost:4173 user@server
```

**IP が変わるサーバー (DHCP)。** `--allow-any-ip` は任意の IPv4 アドレス宛のリクエストを受け付けるため、アドレスの指定は不要です。表示された URL の `SERVER-IP` をサーバーの現在の IP に置き換えて開きます:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-any-ip --lang ja
```

他のコンピューターからはサインインが必要です。`CONTAINEREDITOR_PASSWORD` (8 文字以上) を指定してください。ユーザー名は `CONTAINEREDITOR_USER` がなければ `admin` です。ドメイン名は `--allow-host` に指定しない限り拒否します。

**ネットワークに公開する。** `192.168.0.10` はブラウザーに入力するサーバーのアドレスか名前に置き換えます。Docker の場合:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang ja
```

npm の場合 (`--allow-host` のあるバージョン):

```bash
CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang ja
```

- 表示される**他のコンピューターから**のアドレスを開きます。ブラウザーがユーザー名とパスワードを尋ねます。
- パスワードを指定すると、同じマシンを含むすべてのリクエストで必要になります。10 回間違えたアドレスは 1 分待ちます。
- ビルドはサーバー自身に限られ、Docker ではリモートビルドは無効になります。`--allow-remote-build` (`--allow-build` と併用) で許可できますが、URL を知る人がコマンドを実行できます。
- `-p 8080:4173` の場合は、表示された URL のポートを 8080 に置き換えます。
- **通信は暗号化されない HTTP です。** 信頼できるネットワークでのみ使うか、前段に HTTPS リバースプロキシを置いてください。

## プライベートレジストリ

### 実行中にレジストリを追加・削除する

`--allow-registry-admin` で起動しておけば再起動は不要です:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang ja
```

```bash
podman logs containereditor
```

1. Web エディターで**レジストリ**を押します。
2. ログの**レジストリ管理者トークン**を入力します。
3. ホスト (例: `registry.example.com:5000`) を入力し、非公開イメージならユーザー名とパスワードも入れて**検証して追加**を押します。サーバーが接続とログインを確認し、成功したものだけ保存します。
4. 削除は同じ画面の**削除**です。

- 一覧の各レジストリに通信結果が表示されます: 名前解決のアドレス (DNS)、応答、ログイン。名前が見つからない場合は使用中の DNS サーバーも表示します。
- 管理者トークンを持つ人は、サーバーを任意のホストに接続させ、ログインを保存できます。パスワードと同様に扱ってください。
- 平文 HTTP では、他のコンピューターで入力したパスワードは暗号化されません。SSH トンネルや HTTPS、読み取り専用アカウントを推奨します。
- レジストリファイルのパスワードは base64 エンコードで、暗号化ではありません (所有者のみ読み取り可)。
- `CONTAINEREDITOR_ADMIN_TOKEN` がなければ、起動のたびに新しい管理者トークンが表示されます。

### プライベート証明書を使うレジストリ

「証明書を信頼できません」と出る場合は、起動時に CA 証明書 (PEM) を指定します。実行中には追加できません。そのレジストリから pull できているホストでは通常 `/etc/containers/certs.d/<host:port>/` にあります。`ca.pem` にコピーしてください:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/ca.pem:/run/ca.pem:ro,Z" -e NODE_EXTRA_CA_CERTS=/run/ca.pem \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang ja
```

### 起動時の指定

公開イメージはログインなしで pull できます。ログインが必要なのは非公開リポジトリだけです (ここでの確認とクラスターの pull の両方)。

「イメージ確認」で非公開イメージを読むには、ログインファイルを作ります (読み取り専用アカウント推奨):

```bash
podman login --authfile ./auth.json harbor.example.com
```

そのファイルをコマンドラインやサーバーに指定します:

```bash
CONTAINEREDITOR_AUTH_FILE=./auth.json containereditor check Dockerfile
```

エディターをコンテナーで使う場合 (rootless Podman。Docker では `--userns` の代わりに `--user "$(id -u)"`):

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 --userns=keep-id:uid=1000,gid=1000 \
  -v "$PWD/auth.json:/run/auth.json:ro,Z" -e CONTAINEREDITOR_AUTH_FILE=/run/auth.json containereditor
```

Kubernetes ではファイルを Secret にし、Deployment に次の部分を追加します:

```bash
kubectl create secret generic containereditor-registry --from-file=auth.json
```

```yaml
          env:
            - name: CONTAINEREDITOR_AUTH_FILE
              value: /run/registry/auth.json
          volumeMounts:
            - name: registry-login
              mountPath: /run/registry
              readOnly: true
      volumes:
        - name: registry-login
          secret:
            secretName: containereditor-registry
```

- ファイルにあるレジストリにのみ HTTPS でログイン情報を使います。独自 CA は `NODE_EXTRA_CA_CERTS=/path/ca.pem` で指定します。
- Docker Desktop はパスワードをシステムのキーチェーンに保存するため読み取れません。`podman login --authfile` か、パスワードを含む `auth.json` を使ってください。不要になったら削除し、コミットしないでください。
- 確認に成功するのはエディターがイメージを読めることを意味します。ノードが pull できるかは、ノードのネットワークと `imagePullSecrets` によります。

## Kubernetes で動かす

マニフェストは [`deploy/kubernetes/`](deploy/kubernetes) にあります。サーバーはクラスターで動き、手元のコンピューターから開きます。`registry.example.com` は使用するレジストリに置き換えてください。

### 1. イメージをレジストリに登録する

```bash
podman build -t registry.example.com/containereditor:v0.11.0 https://github.com/beomzh/containereditor.git#v0.11.0
```

```bash
podman login registry.example.com
```

```bash
podman push registry.example.com/containereditor:v0.11.0
```

プライベートレジストリの場合は pull 用の Secret を作り、マニフェストの `imagePullSecrets` のコメントを外します:

```bash
kubectl create secret docker-registry regcred --docker-server=registry.example.com --docker-username=USER --docker-password=PASSWORD
```

### 2. 接続方法を選ぶ

| 状況 | マニフェスト | ブラウザーのアドレス | サインイン |
|---|---|---|---|
| 手元に `kubectl` がある | `port-forward.yaml` | `http://localhost:4173` | 不要 |
| `kubectl` はサーバーにしかない | `port-forward.yaml` + SSH | `http://localhost:4173` | 不要 |
| ブラウザーのみ、ドメインなし | `nodeport.yaml` | `http://ノードIP:30417/` | 必要 |
| ブラウザーのみ、ドメインあり | `ingress.yaml` | `https://editor.example.com/` | 必要 |

### 3. サインイン情報 (nodeport、ingress)

マニフェストを適用する**前に**ユーザー名とパスワードを作ります:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/create-login.sh
```

```bash
sh create-login.sh
```

スクリプトが Secret を作成してサインイン情報を表示します (`-n 名前空間`、再表示は `--show`、パスワード更新と再起動は `--rotate`)。`LOGIN_USER`、`LOGIN_PASSWORD` を指定しなければユーザーは `admin`、パスワードはランダムです。POSIX シェル (Linux、macOS、WSL、Git Bash) が必要です。スクリプトを使わない場合:

```bash
kubectl create secret generic containereditor-login --from-literal=username=admin --from-literal=password='change-this-password'
```

Secret を参照できる人を制限してください。アドレスを開くとブラウザーがサインインを求めます。

### 4. 適用して接続する

選んだマニフェスト (例: `nodeport.yaml`) を取得し、イメージ (とホスト名) を直して適用します:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/nodeport.yaml
```

```bash
kubectl apply -f nodeport.yaml
```

**A. 手元に `kubectl` がある**

```bash
kubectl port-forward service/containereditor 4173:4173
```

`http://localhost:4173` を開きます。コマンドは実行したままにします。

**B. `kubectl` はサーバーにしかない**

サーバーで:

```bash
kubectl port-forward service/containereditor 4173:4173
```

手元の別のターミナルで:

```bash
ssh -N -L 4173:127.0.0.1:4173 user@SERVER
```

その後、手元で `http://localhost:4173` を開きます。`port-forward --address 0.0.0.0` はトークンなしで公開されるため使わないでください。

**C. ブラウザーのみ、ドメインなし**

```bash
kubectl get nodes -o wide
```

手元から到達できる `INTERNAL-IP` (または `EXTERNAL-IP`) とポート `30417` を使います。ファイアウォールでこのポートを許可してください。

**D. ブラウザーのみ、ドメインあり**

`ingress.yaml` の `editor.example.com` を変更し、記載の TLS Secret を作成して、DNS を ingress controller に向けます。OpenShift では Ingress の部分と `runAsUser` の行を削除し、`--allow-host` に同じ名前を指定して Route を作ります:

```bash
oc create route edge containereditor --service=containereditor --port=http --hostname=editor.apps.example.com
```

### 5. うまくいかないとき

| 症状 | 確認すること |
|---|---|
| `401` | ユーザー名・パスワードがないか誤り。 |
| `429` | パスワードの誤りが多すぎます。1 分待ってください。 |
| `403 forbidden host` | アドレスの名前が `--allow-host` と異なります。 |
| `ImagePullBackOff` | イメージ名、ノードからレジストリへの到達性、`imagePullSecrets` (`kubectl describe pod -l app.kubernetes.io/name=containereditor`) |
| 接続タイムアウト | ファイアウォール、ノード IP、`kubectl get pod,svc` |

Kubernetes 内ではイメージをビルドできません (Docker ソケットがないため)。編集と検査は使えます。

## Helm チャートを書く

**Helm** タブは、チャートのファイル (`Chart.yaml`、`values.yaml`、テンプレート) を編集する画面です。新しいチャート (Deployment と Service) から始めるか、**Kubernetes YAML から取り込む**で Kubernetes ページの YAML を使い、**ファイルを追加**やドロップでファイルを増やし、チャートを `.tgz` でダウンロードします。

既存のチャートも開けます: **チャートを開く (.tgz)**、**フォルダーを開く**、またはページへのドロップ。テキストファイルはパスのまま取り込みます。圧縮されたサブチャート (`charts/*.tgz`) はフォルダーに展開します。バイナリと 256 KB を超えるファイルは取り込めなかった一覧に表示され、ダウンロードには含まれません (最大 200 件)。

エディターは Helm なしでできる検査をします: YAML と `Chart.yaml` の項目、閉じていない `{{ }}`、足りない `end`、未定義のテンプレート、`values.yaml` にない `.Values` の項目。実際の結果は、サーバーを `--allow-helm` で起動すると **検査** と **レンダリング** が `helm lint` と `helm template` を実行して表示します (イメージに Helm が入っています)。問題はファイルと行に結び付きます。

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --allow-helm
```

`--allow-helm` では、送ったファイルでサーバーが Helm を実行します。受け付けるのはチャートのファイル (チャート内の普通の名前のテキストファイル) のみで 1 MB まで、一時フォルダーでクラスターなしに 1 つずつ実行します。Compose では `EDITOR_SERVE_ARGS` に `--allow-helm` を追加してください。

## Web エディター

| 領域 | 機能 |
|---|---|
| エディター | 構文の色分け、問題行の表示、メッセージをクリックして移動 |
| ステージと設定 (左) | `FROM` の変更、`ARG` `ENV` `LABEL` `USER` `WORKDIR` `EXPOSE` `CMD` `ENTRYPOINT` の追加・変更・削除、ステージの追加・削除・分割・書き出し |
| 結果プレビュー | ステージの流れ、起動プロセス、ユーザー、環境変数、ポート、コピーされるファイル、レイヤー、`--build-arg` の試行 |
| 互換性 | ベースイメージが linux/amd64、linux/arm64、windows/amd64、windows/arm64 にあるか |
| ビルド | 実際のビルド。結果の場所を前後で表示 |

言語: 英語 (既定)、韓国語、中国語、日本語。

## S2I イメージでビルドする

S2I (Source-to-Image) イメージは、その言語のビルド方法をあらかじめ備えています。**新規作成…** で **S2I** を選ぶか、`containereditor new s2i` を実行します:

```dockerfile
FROM registry.access.redhat.com/ubi9/nodejs-22:1
COPY --chown=1001:0 . /tmp/src
RUN /usr/libexec/s2i/assemble
EXPOSE 8080
USER 1001
CMD ["/usr/libexec/s2i/run"]
```

1. `COPY` が手元のフォルダーを **`/tmp/src`** に置きます。`assemble` は **ここを読みます。**
2. `assemble` がその内容をアプリのフォルダーに移すか、ビルドします。
3. コンテナーが起動すると `run` がアプリを実行します。

| イメージ (UBI 9) | スクリプトの場所、ユーザー | `assemble` が `/tmp/src` から読むもの | 出力先 | `run` が起動するもの |
|---|---|---|---|---|
| `nodejs-22`, `nodejs-24` | `/usr/libexec/s2i`, 1001 | `package.json`: `npm install`、`npm run build` があれば実行、その後開発用依存を削除 | `/opt/app-root/src` | `npm run start` |
| `python-312` | `/usr/libexec/s2i`, 1001 | `requirements.txt`、`setup.py`、`pyproject.toml`: `pip install` | `/opt/app-root/src` | `app.sh`、なければ `app.py` |
| `openjdk-17`, `openjdk-21` | `/usr/local/s2i`, 185 | `pom.xml`: Maven ビルド | `/deployments` | `/deployments` の jar |

- `FROM` を変えるときは、スクリプトの場所とユーザーも表に合わせて変えます。
- 設定は `RUN .../assemble` の**前に** `ENV` で書きます。例: `ENV NPM_BUILD=compile` (ビルドスクリプト名)、`NPM_RUN=dev` (起動するスクリプト)、`APP_FILE=main.py`。
- フォルダー全体がコピーされます。`.dockerignore` に `node_modules`、`.git`、秘密ファイルを書いてください。

ほかのイメージはルールが異なります。スクリプトの内容は直接読んで確認できます (`podman` でも同じです):

```bash
docker run --rm registry.access.redhat.com/ubi9/nodejs-22:1 cat /usr/libexec/s2i/assemble
```

## 調査用ツールのイメージ

`FROM` とコンテナーの `image` 欄で候補に出ます:

| イメージ | 含まれるツール |
|---|---|
| `registry.k8s.io/kubectl:v1.37.3` | kubectl |
| `alpine/k8s:1.37.3` | kubectl, curl, nc, ping |
| `nicolaka/netshoot:v0.17` | curl, telnet, ss, nc, dig, ping |
| `curlimages/curl:8.23.0` | curl, nc, ping |
| `busybox:1.37` | telnet, nc, ping |
| `registry.access.redhat.com/ubi9/ubi:latest` | curl, ss |

`registry.k8s.io/kubectl` にはシェルがありません。kubectl はクラスターとマイナーバージョン 1 以内に合わせてください。

クラスター内からネットワークを確認する一時 Pod:

```bash
kubectl run net --rm -it --image=nicolaka/netshoot:v0.17 --restart=Never -- bash
```

## 入力候補 (自動補完)

オプションを覚える必要はありません。どちらのエディターも入力中に説明付きの候補を表示します。

| キー | 動作 |
|---|---|
| `↑` `↓` のあと `Enter` か `Tab` | 選んで挿入 |
| `Esc` | 閉じる |
| `Ctrl+Space`、`Alt+/` (macOS は `Option+/`)、**候補** ボタン | 候補を表示 |

- Dockerfile: 命令、オプション、イメージと実際のタグ、ステージ名、変数、ユーザー、ポート
- Kubernetes: 位置に合うキー、指定できる値、ファイル内の ConfigMap・Secret・Service 名、Dockerfile のポート
- 自由に入力できる値 (イメージ、ポート、パス) では、矢印で選ばない限り `Enter` は入力内容を保ちます。

## 編集キー

一般的なコードエディターと同じように操作できます。**F1** か **⌨ ショートカット** で Windows/Linux と macOS の全キーを表示します。

- `"` `'` `` ` `` `(` `[` `{` を入力すると対になり、選択して入力すると囲みます。
- `Tab` / `Shift+Tab` でインデント。エディターから出るには `Esc` の後に `Tab`。
- `Ctrl/Cmd+/` でコメント、`Alt/Option+↑↓` で行移動 (`Shift` を加えると複製)。
- `RUN dnf install -y tel` と入力すると `telnet` を提案します。パッケージ名はディストリビューション (`apt`、`dnf`、`apk`、`pip`、`npm`) に合わせます。
- 横のフォームに入力した値はすぐに反映されます。
- テーマは上部でライト・ダーク・システムから選べます。
- 横のパネルの各項目は最初は閉じていて（**このファイルのオブジェクト** を除く）、▾ で開きます。上部に **すべて開く / すべて閉じる** があります。

## Kubernetes YAML

Web エディター上部の **Kubernetes** を開きます。左のフォームを入力すると中央の YAML が変わり、コメントは保持されます。

- 対応する種類: Deployment, StatefulSet, DaemonSet, Job, CronJob, Service, ConfigMap, Secret, Ingress, Route (OpenShift), PersistentVolumeClaim, PersistentVolume, ServiceAccount, Role, ClusterRole, RoleBinding, ClusterRoleBinding, Namespace, HorizontalPodAutoscaler, NetworkPolicy, PodDisruptionBudget, ResourceQuota, LimitRange
- **スケール・通信・制限:** HPA、PDB、NetworkPolicy を追加すると、ファイル内のワークロードに合わせて関連付けます。通信ルールは方向、相手 (Pod、名前空間、IP 範囲、DNS)、ポートを選んで追加します。CPU requests の不足、ノードの drain を止める PDB、DNS を許可しない送信制限、順序の誤った LimitRange の値を指摘します。
- **GPU:** コンテナーの設定で `nvidia.com/gpu`・`amd.com/gpu`・Intel を選ぶと `limits` に書き込まれます。nodeSelector と toleration は別の項目です。
- **権限 (RBAC):** ServiceAccount の **このアカウントに権限を与える** でリソースと操作をチェックすると、Role (または ClusterRole) とバインディングが作られます。**管理者・開発者・閲覧者** を選ぶと、組み込みの `admin`・`edit`・`view` ClusterRole へのバインディングだけを追加します。Role では操作をチェックボックスで変更でき、`apiGroups` はチェックしたリソースに合わせます。リソースはグループ (アプリと Pod、ネットワーク、設定と Secret、ストレージ、アカウント) ごと、または全部まとめてチェックできます。`*`、`cluster-admin`、Secret へのアクセスは指摘します。
- よくある間違いの検査: 何も選ばない selector、リソース制限なし、タグのないイメージ、存在しないオブジェクトの参照
- **Dockerfile との連携:** `containerPort` と `EXPOSE`、`runAsNonRoot` と `USER`、`command`/`args` が置き換える内容
- Secret の値は伏せて表示し、ブラウザーには保存しません。
- **選んで操作:** チェックすると、エディターと問題一覧には選んだものだけが表示され、編集はファイル全体に反映されます。**選択分を保存** は選んだものだけを保存します。**選択分を削除** と **すべて削除** は確認してから実行し、元に戻せます。選んだものに: namespace の指定、ラベル値の一括変更 (ラベル・selector・Pod テンプレート)、ラベルの一括追加。名前を変えると参照も更新します。
- 接続一覧は Deployment ↔ Service ↔ Ingress/Route を表示します: `✓` 正常、`!` 不一致、`?` ファイルにない。
- **Helm チャート:** 右の **Helm チャート** カード (または下のコマンド) が、YAML を同じオブジェクトにレンダリングされるチャートにします。イメージ、replicas、リソース、ホスト、容量、Secret の値は `values.yaml` に移り、Secret の値はコピーしないためインストール時に求められます。名前空間は `helm install -n` に任せ、`Namespace` オブジェクトはチャートに入れません。
- **値を選ぶ。** 「values.yaml に移す値」で、インストール時に変更できるようにしたいものにチェックします。推奨項目 (イメージ、replicas、リソース、ホスト、容量、Service の種類) か、任意のオブジェクトの任意の通常値 (名前や値で絞り込み) を選べ、残りはテンプレートに残ります。コマンドラインでは `--values recommended|all|none`、`--param Deployment/web:spec.template.spec.containers.0.env.0.value` (複数可)、すべての選択肢を見る `--list` を使います。Secret の値は常にインストール時に求めます。
- **Chart.yaml と values.yaml。** `Chart.yaml` にはチャートの情報 (名前、バージョン、`appVersion`、説明) が入ります (カードで、または `--chart-name`、`--chart-version`、`--app-version`、`--description` で指定)。`values.yaml` にはインストール時に変える値が入ります。イメージタグは `appVersion` に従わせられ (カードのチェックボックス、または `--tag-from-app-version`)、その場合 `values.yaml` のタグは空で、チャートは `appVersion` を使います。カードはチャートのすべてのファイルと用途を一覧し、クリックしたファイルの内容を表示します。

```bash
containereditor k8s new Deployment
```

```bash
containereditor k8s helm k8s.yaml --chart-name shop --chart-version 1.0.0 --out shop-1.0.0.tgz
```

フォルダー (`--out shop`) にも書け、空でないフォルダーは `--force` なしでは上書きしません。インストール: `helm install shop ./shop-1.0.0.tgz --set dbSecret.password=…`。

```bash
containereditor k8s validate k8s.yaml --dockerfile Dockerfile
```

よくある間違いの検査であり、クラスターの完全なスキーマ検証ではありません。クラスターには接続しません。

## コマンドライン

| コマンド | 説明 |
|---|---|
| `validate [ファイル]` | 構文とベストプラクティスの検査 (`--strict`、`--json`) |
| `check [ファイル]` | `FROM` イメージの存在確認とプラットフォーム表。`--platform` で指定したものが非対応なら失敗 |
| `preview [ファイル]` | ステージと結果イメージ (`--online` はベースの設定も取得) |
| `new [テンプレート]` | `node`、`go`、`python`、`java`、`gradle`、`rust`、`s2i`、`windows`、`blank` |
| `add` / `set` / `remove` / `from` | 命令の編集。例: `set Dockerfile ENV NODE_ENV=production` |
| `stage add\|remove\|rename\|split\|extract` | ステージ操作 |
| `build [ファイル]` | Docker/Podman でビルド (`--dry-run` はコマンドのみ表示) |
| `k8s helm [ファイル]` | Kubernetes YAML から Helm チャートを作る (`--chart-name`、`--chart-version`、`--out フォルダー\|ファイル.tgz`) |
| `serve` | Web エディターを起動 (`--allow-registry-admin`: 実行中のレジストリ管理) |

ファイルを省略すると `Dockerfile`、次に `Containerfile` を使います。全オプションは `containereditor --help --lang ja`。終了コード: `0` 正常、`1` 問題あり、`2` 使い方の誤り、`3` ビルド失敗。

## ビルド結果の出力先

| `--output` | 結果 | 場所 |
|---|---|---|
| `image` (既定) | `--tag` のイメージ | エンジンのローカルイメージストア。Docker Desktop や Podman machine では仮想マシン内 |
| `archive` | `docker load` 用の `.tar` | `--dest` で指定したファイル |
| `folder` | 最終ステージのファイル | `--dest` で指定したフォルダー |

場所はビルド**開始前に**表示します。既存ファイルと空でないフォルダーは上書きしません (CLI は `--force`)。元の Dockerfile は変更しません。

## 対応プラットフォーム

| ホスト | ツールとテスト | CI での実ビルド |
|---|---|---|
| Linux amd64 / arm64 | 対応 | 確認 |
| Windows amd64 | 対応 | 確認 (Windows コンテナー: イメージ、アーカイブ) |
| Windows arm64 | 対応 | 未確認 (CI ランナーに Docker がない) |

- Linux イメージには Linux エンジン、Windows イメージには Windows の Docker デーモンが必要です。
- Windows デーモンはフォルダー展開に対応していません。
- 別の CPU アーキテクチャーのビルドには QEMU エミュレーションが必要です。
- Podman は CI で Linux の rootless (amd64、arm64) として試験しています。

## 制限

- プレビューはビルドせずに解釈するため、`RUN` で作られるファイルやユーザーは表示されません。
- 独自の検査ルールのため、Docker/Podman のすべてのエラーは検出できません。
- 非公開イメージの確認にはログインが必要です (プライベートレジストリ参照)。
- 既知の公開レジストリにのみ接続します。独自レジストリ: `CONTAINEREDITOR_REGISTRIES=harbor.example.com containereditor check`
- Docker Hub は匿名リクエストに上限があります。
- フォームや `set` で `ARG`/`ENV` を変更すると、その命令内のコメントや引用符の形が変わることがあります。

## セキュリティ

ビルドは Dockerfile のコマンドをあなたのマシンで実行します。ブラウザーからのビルドは `--allow-build` が必要で、表示された URL のトークンを使い、ワークスペース内に制限されます。詳細: [SECURITY.ja.md](SECURITY.ja.md)。

## ライセンス

[Apache-2.0](LICENSE) © 2026 beomzh
