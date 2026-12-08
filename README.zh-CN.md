# <img src="public/logo.svg" alt="" width="40" align="top"> Container Editor

[English](README.md) | [한국어](README.ko.md) | 简体中文 | [日本語](README.ja.md)

编写和修改 **Dockerfile / Containerfile**，检查语法，预览最终镜像并执行构建。支持网页和命令行，仅依赖一个第三方包（`yaml`）。 还可以编辑 **Kubernetes YAML**，并对照 Dockerfile 进行检查。

## 快速开始

只需安装并运行 Docker。Linux、macOS、Windows 命令相同。

### 1. 获取编辑器（只需一次）

```bash
docker build -t containereditor https://github.com/beomzh/containereditor.git#main
```

大约需要一分钟，无需下载或克隆任何内容。

### 2. 启动

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 containereditor
```

保持此终端打开。按 `Ctrl+C` 停止。

### 3. 在浏览器中打开

访问 **http://localhost:4173/?lang=zh**，其中已有一个示例 Dockerfile。

- 用 **打开** 载入自己的 Dockerfile，或直接在中间编写。
- **① 检查镜像** 会告诉你 `FROM` 镜像是否存在。
- 右侧显示镜像的最终样子。
- **保存** 会下载文件。

### 遇到问题时

| 看到的信息 | 解决办法 |
|---|---|
| `Cannot connect to the Docker daemon` | 启动 Docker。Linux 上出现 `permission denied` 时使用 `sudo docker …` |
| `port is already allocated` / `address already in use` | 换端口：`-p 127.0.0.1:8080:4173`，然后访问 http://localhost:8080 |
| 页面打不开 | 确认第 2 步的终端仍在运行 |

## 使用方法

1. 在顶部选择 **Dockerfile** 或 **Kubernetes**。
2. 在**新建**中选择模板，或**打开**、拖入你的文件。
3. 在左侧表单中修改（点击标题展开），或直接在编辑器中输入，两者实时同步。
4. 查看编辑器下方的检查结果，点击条目跳转到对应行。
5. 点**检查镜像**确认镜像和标签是否存在。仍在查询的条目会显示转圈图标。
6. 点**保存**下载文件。

**"没有 linux/amd64 的镜像"** 表示镜像存在，但只提供其他平台。`mcr.microsoft.com/windows/nanoserver` 之类的 Windows 镜像需要 `windows/amd64`：使用提示下方的**切换平台**按钮，或顶部的**平台**列表。

编辑器的**帮助**按钮也有相同说明，`containereditor help --lang zh` 列出全部命令、选项和环境变量。

## 可选：处理本地目录中的文件

检查当前目录的 `Dockerfile`：

```bash
docker run --rm -v "$PWD:/work" containereditor validate --lang zh
```

**在编辑器中构建。** Linux：

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 \
  -v "$PWD:/work" --user "$(id -u):$(id -g)" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  containereditor serve --allow-build --lang zh
```

使用 Docker Desktop 的 macOS、Windows（PowerShell 请写成一行并使用 `${PWD}`）：

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 -v "$PWD:/work" -v /var/run/docker.sock:/var/run/docker.sock --group-add 0 containereditor serve --allow-build --lang zh
```

完整打开输出的网址（以 `#token=…` 结尾），然后使用 **② 构建** 标签页。结果请选择 **本地镜像** 或 **镜像文件 (.tar)**。

> **Docker 套接字可以完全控制宿主机。** 仅在构建时挂载，且只构建可信文件。请保留 `-p` 中的 `127.0.0.1:`，否则同一网络的其他人可以访问。

## 使用 Podman 开始

同一镜像也可用 Podman 运行，访问地址同上。

```bash
podman build -t containereditor https://github.com/beomzh/containereditor.git#main
```

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 containereditor serve --lang zh
```

**检查当前目录中的文件**（rootless）。`:Z` 用于 SELinux；请在项目目录中执行，不要在主目录执行：

```bash
podman run --rm --userns=keep-id --user "$(id -u):$(id -g)" -v "$PWD:/work:Z" containereditor validate --lang zh
```

**在 IP 会变化的服务器上持续运行。** 把输出网址中的 `SERVER-IP` 换成实际地址： 请改成你自己的密码，用 `admin` 登录。

```bash
podman run -d --restart=always --init --name containereditor -p 4173:4173 \
  -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --lang zh
```

```bash
podman logs containereditor
```

若要重启后自动启动：执行 `systemctl --user enable podman-restart` 和 `loginctl enable-linger "$USER"`。使用 `firewalld` 时用 `sudo firewall-cmd --add-port=4173/tcp` 开放端口。

使用 Podman 时无法在此容器内构建镜像。如需构建，请用 npm 安装后执行 `containereditor build --engine podman`。

## 使用 Compose 运行

compose 文件**默认向其他电脑开放**（端口 4173，明文 HTTP）。启动前请在 `.env` 中设置 `CONTAINEREDITOR_PASSWORD`，否则编辑器不会启动。仅本机使用时设置 `EDITOR_BIND=127.0.0.1` 和 `EDITOR_SERVE_ARGS=" "`。

**更新后请先 `down`。** 只执行 `up -d --build` 会构建新镜像，但旧容器仍在运行。名称旁的版本号（悬停可见启动时间）显示实际运行的版本：

```bash
podman-compose -f podman-compose.yaml down
```

```bash
podman-compose -f podman-compose.yaml up -d --build
```

Docker 和 Podman 的 compose 文件在 `deploy/compose/`。请克隆仓库后运行：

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

出现 `aardvark-dns ... Address already in use` 表示主机自己在运行 DNS 服务器。Podman 文件使用默认网络以避免该问题；若旧版本出现过该错误，请先 `down`，更新后重新启动。

打开 http://localhost:4173。访问地址和令牌在日志中（Podman 请用 `podman` 和对应文件）：

```bash
docker compose -f docker-compose.yaml logs
```

设置写在 `.env` 中（文件内逐行说明）：语言、镜像仓库、从其他电脑访问、令牌。从其他电脑访问时请设置 `CONTAINEREDITOR_PASSWORD`。 登录文件或私有 CA 放在 `config/`。编辑器以用户 1000 运行，需让它能读取：

```bash
sudo chown 1000 config/auth.json            # Docker on Linux, rootful Podman
podman unshare chown 1000 config/auth.json  # rootless Podman
```

停止时把 `up -d --build` 换成 `down`。网页中添加的仓库保存在 `registry-data` 卷中，直到执行 `down -v`。

## 服务器上的文件

使用 `--allow-files` 启动后，**服务器文件**按钮可以打开、保存和下载服务器某个目录（`--workspace`，容器中为 `/work`）里的 Dockerfile 和 YAML/JSON 文件。请把目录挂载到该位置。编辑器以用户 1000 运行，请先授权：

```bash
mkdir -p work && sudo chown -R 1000:1000 work
```

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/work:/work:Z" containereditor serve --allow-any-ip --allow-files
```

compose 挂载 `deploy/compose/work`（或 `EDITOR_WORK_DIR`），请在 `EDITOR_SERVE_ARGS` 中加入 `--allow-files`。只列出目录下的文件，不跟随符号链接，覆盖前会询问。顶部的**打开**和**保存**仍使用你自己的电脑。

**面板：** 拖动编辑器两侧的分隔条调整左右面板宽度，点 `‹` `›` 折叠，双击分隔条还原。

## 环境变量

设置通过环境变量完成。写在命令之前；容器用 `-e` 并放在**镜像名之前**：

```bash
CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor serve
podman run --rm --init -p 127.0.0.1:4173:4173 -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor
```

镜像名之后的内容会作为编辑器参数，而不是环境变量。像 `containereditor serve set ENV X=Y` 这样会被拒绝并给出提示。

| 变量 | 含义 |
|---|---|
| `CONTAINEREDITOR_REGISTRIES` | 额外访问的仓库主机，逗号分隔（`host` 或 `host:port`） |
| `CONTAINEREDITOR_AUTH_FILE` | `podman login --authfile` 生成的登录文件 |
| `CONTAINEREDITOR_REGISTRY_FILE` | 保存网页中添加的仓库的文件 |
| `CONTAINEREDITOR_ADMIN_TOKEN` | 固定仓库管理员令牌（16 位以上） |
| `CONTAINEREDITOR_USER` | 登录用户名（默认 `admin`） |
| `CONTAINEREDITOR_PASSWORD` | 登录密码，至少 8 位（远程访问必填） |
| `NODE_EXTRA_CA_CERTS` | 私有 CA 的 PEM 文件 |
| `CONTAINEREDITOR_LANG` | 默认语言：`en`、`ko`、`zh`、`ja` |
| `CONTAINEREDITOR_LOG_FILE` | 同时把日志写入该文件（默认关闭） |
| `CONTAINEREDITOR_LOG_MAX_SIZE` | 日志文件达到该大小时轮转（默认 10m） |
| `CONTAINEREDITOR_LOG_MAX_FILES` | 保留的历史日志文件数（默认 5） |

### 日志

编辑器记录镜像检查、仓库添加与删除（含客户端地址）、被拒绝的管理员令牌、构建和错误。不记录密码和令牌。指定文件即可保留，按大小轮转（`editor.log` → `editor.log.1` …），仅所有者可读。

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_LOG_FILE=/data/logs/containereditor.log \
  containereditor serve --allow-any-ip
```

compose 已写入 `/data/logs/containereditor.log`（10 MB，保留 5 个历史文件），并限制控制台日志大小。查看方法：

```bash
podman exec containereditor tail -f /data/logs/containereditor.log
```

```bash
cd deploy/compose && podman-compose -f podman-compose.yaml exec containereditor tail -f /data/logs/containereditor.log
```

## 不用 Docker（npm）

需要 Node.js 22 或更高版本。

```bash
npm install -g github:beomzh/containereditor#v0.10.0
```

```bash
containereditor serve --lang zh
```

然后打开 http://localhost:4173。其他命令见[命令行](#命令行)。

## 从其他电脑访问

默认只能在运行它的电脑上打开。

**SSH 隧道**（无需改设置，通信加密）。在自己的电脑上执行，然后打开 http://localhost:4173：

```bash
ssh -N -L 4173:localhost:4173 user@server
```

**IP 会变化的服务器（DHCP）。** `--allow-any-ip` 接受发往任意 IPv4 地址的请求，无需列出地址。把输出网址中的 `SERVER-IP` 换成服务器当前 IP 后打开：

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-any-ip --lang zh
```

其他电脑需要登录：设置 `CONTAINEREDITOR_PASSWORD`（至少 8 个字符）；未设置 `CONTAINEREDITOR_USER` 时用户名为 `admin`。域名若未用 `--allow-host` 列出仍会被拒绝。

**开放到网络。** 把 `192.168.0.10` 换成你将在浏览器中输入的服务器地址或名称。使用 Docker：

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang zh
```

使用 npm（需含 `--allow-host` 的版本）：

```bash
CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang zh
```

- 打开打印出的**从其他电脑访问**网址，浏览器会询问用户名和密码。
- 设置密码后，包括本机在内的所有请求都需要它。输错 10 次后该地址需等待一分钟。
- 构建仅限服务器本机；使用 Docker 时即远程构建关闭。可用 `--allow-remote-build`（配合 `--allow-build`）开启，但持有网址的人即可执行命令。
- 若使用 `-p 8080:4173`，请把网址中的端口改为 8080。
- **通信为未加密的 HTTP。** 仅在可信网络中使用，或在前面加 HTTPS 反向代理。

## 私有镜像仓库

### 运行中添加或删除镜像仓库

以 `--allow-registry-admin` 启动后无需重启：

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang zh
```

```bash
podman logs containereditor
```

1. 在网页编辑器中点**镜像仓库**。
2. 输入日志中的**仓库管理员令牌**。
3. 填写主机（如 `registry.example.com:5000`），私有镜像再填用户名和密码，然后点**验证并添加**。服务器先连接并登录，只保存成功的项目。
4. 在同一窗口用**删除**移除。

- 列表中的每个仓库会显示通信结果：名称解析到的地址（DNS）、响应和登录。找不到名称时会同时显示所用的 DNS 服务器。
- 持有管理员令牌的人可以让服务器访问任意主机并保存登录信息，请像密码一样保管。
- 明文 HTTP 下，在其他电脑输入的密码未加密。建议用 SSH 隧道或 HTTPS，并使用只读账号。
- 仓库文件中的密码只是 base64 编码而非加密（仅所有者可读）。
- 未设置 `CONTAINEREDITOR_ADMIN_TOKEN` 时，每次启动都会打印新的管理员令牌。

### 使用私有证书的仓库

若提示不信任证书，需要在启动时指定 CA 证书（PEM），运行中无法添加。已能从该仓库拉取的主机上通常在 `/etc/containers/certs.d/<host:port>/`。复制为 `ca.pem`：

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/ca.pem:/run/ca.pem:ro,Z" -e NODE_EXTRA_CA_CERTS=/run/ca.pem \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang zh
```

### 启动时指定

公开镜像无需登录即可拉取，只有私有仓库需要登录（在此检查和集群拉取时都需要）。

要让“检查镜像”读取私有镜像，请生成登录文件（建议使用只读账号）：

```bash
podman login --authfile ./auth.json harbor.example.com
```

然后将该文件提供给命令行或服务器：

```bash
CONTAINEREDITOR_AUTH_FILE=./auth.json containereditor check Dockerfile
```

以容器方式运行编辑器时（rootless Podman；Docker 请用 `--user "$(id -u)"` 代替 `--userns`）：

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 --userns=keep-id:uid=1000,gid=1000 \
  -v "$PWD/auth.json:/run/auth.json:ro,Z" -e CONTAINEREDITOR_AUTH_FILE=/run/auth.json containereditor
```

在 Kubernetes 上，将该文件做成 Secret，并在 Deployment 中添加以下部分：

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

- 只对文件中列出的仓库通过 HTTPS 使用登录信息。自有 CA 用 `NODE_EXTRA_CA_CERTS=/path/ca.pem` 指定。
- Docker Desktop 将密码保存在系统钥匙串中，无法读取；请使用 `podman login --authfile` 或包含密码的 `auth.json`。不再需要时删除该文件，切勿提交到仓库。
- 检查成功表示编辑器能读取该镜像。节点能否拉取还取决于节点网络和 `imagePullSecrets`。

## 在 Kubernetes 上运行

清单文件在 [`deploy/kubernetes/`](deploy/kubernetes)。服务器运行在集群中，你从自己的电脑访问。请将 `registry.example.com` 换成你的镜像仓库。

### 1. 将镜像推送到仓库

```bash
podman build -t registry.example.com/containereditor:v0.10.0 https://github.com/beomzh/containereditor.git#v0.10.0
```

```bash
podman login registry.example.com
```

```bash
podman push registry.example.com/containereditor:v0.10.0
```

如果是私有仓库，请创建拉取 Secret，并取消清单中 `imagePullSecrets` 的注释：

```bash
kubectl create secret docker-registry regcred --docker-server=registry.example.com --docker-username=USER --docker-password=PASSWORD
```

### 2. 选择访问方式

| 你的情况 | 清单 | 浏览器地址 | 登录 |
|---|---|---|---|
| 本机有 `kubectl` | `port-forward.yaml` | `http://localhost:4173` | 不需要 |
| 只有服务器有 `kubectl` | `port-forward.yaml` + SSH | `http://localhost:4173` | 不需要 |
| 只用浏览器，没有域名 | `nodeport.yaml` | `http://节点IP:30417/` | 需要 |
| 只用浏览器，有域名 | `ingress.yaml` | `https://editor.example.com/` | 需要 |

### 3. 登录账号（nodeport、ingress）

在应用清单**之前**创建用户名和密码：

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/create-login.sh
```

```bash
sh create-login.sh
```

脚本会创建 Secret 并打印账号（`-n 命名空间`，用 `--show` 再次查看，`--rotate` 更换密码并重启）。未指定 `LOGIN_USER`、`LOGIN_PASSWORD` 时用户名为 `admin`、密码随机。需要 POSIX shell（Linux、macOS、WSL、Git Bash）。不用脚本时：

```bash
kubectl create secret generic containereditor-login --from-literal=username=admin --from-literal=password='change-this-password'
```

请限制可读取 Secret 的人员。打开网址时浏览器会询问登录信息。

### 4. 应用并连接

下载所选清单（例如 `nodeport.yaml`），修改镜像（和主机名）后应用：

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/nodeport.yaml
```

```bash
kubectl apply -f nodeport.yaml
```

**A. 本机有 `kubectl`**

```bash
kubectl port-forward service/containereditor 4173:4173
```

打开 `http://localhost:4173`。保持该命令运行。

**B. 只有服务器有 `kubectl`**

在服务器上：

```bash
kubectl port-forward service/containereditor 4173:4173
```

在本机的另一个终端：

```bash
ssh -N -L 4173:127.0.0.1:4173 user@SERVER
```

然后在本机打开 `http://localhost:4173`。不要使用 `port-forward --address 0.0.0.0`，那会在没有令牌的情况下暴露编辑器。

**C. 只用浏览器，没有域名**

```bash
kubectl get nodes -o wide
```

使用本机可访问的 `INTERNAL-IP`（或 `EXTERNAL-IP`）和端口 `30417`。防火墙需放行该端口。

**D. 只用浏览器，有域名**

修改 `ingress.yaml` 中的 `editor.example.com`，创建其中指定的 TLS Secret，并将 DNS 指向 ingress controller。在 OpenShift 上删除 Ingress 部分和 `runAsUser` 行，在 `--allow-host` 中写相同名称，然后创建 Route：

```bash
oc create route edge containereditor --service=containereditor --port=http --hostname=editor.apps.example.com
```

### 5. 遇到问题时

| 现象 | 检查 |
|---|---|
| `401` | 用户名或密码缺失或错误。 |
| `429` | 密码错误次数过多，请等待一分钟。 |
| `403 forbidden host` | 地址中的名称与 `--allow-host` 不一致。 |
| `ImagePullBackOff` | 镜像名称、节点能否访问仓库、`imagePullSecrets` (`kubectl describe pod -l app.kubernetes.io/name=containereditor`) |
| 连接超时 | 防火墙、节点 IP、`kubectl get pod,svc` |

在 Kubernetes 中无法构建镜像（没有 Docker 套接字）。编辑和检查可用。

## 编写 Helm 图表

**Helm** 标签页用于编辑图表的文件：`Chart.yaml`、`values.yaml` 和模板。可从新图表（一个 Deployment 和一个 Service）开始，或点击**从 Kubernetes YAML 导入**使用 Kubernetes 页面的 YAML，用**添加文件**或拖放添加文件，并把图表下载为 `.tgz`。

也可以打开已有的图表：**打开图表 (.tgz)**、**打开文件夹**，或拖放到页面上。文本文件保持原路径；打包的子图表（`charts/*.tgz`）会解包成文件夹；二进制文件和超过 256 KB 的文件会列为未导入，下载的图表中不包含（最多 200 个文件）。

编辑器会做无需 Helm 的检查：YAML 和 `Chart.yaml` 的字段、未闭合的 `{{ }}`、缺少的 `end`、未定义的模板，以及 `values.yaml` 中没有的 `.Values` 项。要得到真实结果，请用 `--allow-helm` 启动服务器：**检查**和**渲染**会运行 `helm lint` 和 `helm template`（镜像已包含 Helm）并显示结果，问题会对应到文件和行。

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --allow-helm
```

开启 `--allow-helm` 后，服务器会对你发送的文件运行 Helm：只接受图表文件（图表内名称常规的文本文件），最大 1 MB，在临时目录中运行，不连接集群，一次只运行一个。在 Compose 中，请把 `--allow-helm` 加入 `EDITOR_SERVE_ARGS`。

## 网页编辑器

| 区域 | 功能 |
|---|---|
| 编辑器 | 语法着色、问题行标记、点击消息跳转 |
| 阶段与设置（左侧） | 修改 `FROM`；添加、修改、删除 `ARG` `ENV` `LABEL` `USER` `WORKDIR` `EXPOSE` `CMD` `ENTRYPOINT`；添加、删除、拆分、导出阶段 |
| 结果预览 | 阶段流程、启动进程、用户、环境变量、端口、复制的文件、层、试用 `--build-arg` |
| 兼容性 | 基础镜像是否支持 linux/amd64、linux/arm64、windows/amd64、windows/arm64 |
| 构建 | 实际构建，构建前后都显示结果位置 |

语言：英语（默认）、韩语、中文、日语。

## 使用 S2I 镜像构建

S2I（Source-to-Image）镜像已经内置了对应语言的构建方法。在**新建…** 中选择 **S2I**，或运行 `containereditor new s2i`：

```dockerfile
FROM registry.access.redhat.com/ubi9/nodejs-22:1
COPY --chown=1001:0 . /tmp/src
RUN /usr/libexec/s2i/assemble
EXPOSE 8080
USER 1001
CMD ["/usr/libexec/s2i/run"]
```

1. `COPY` 将你的目录放到 **`/tmp/src`**。`assemble` **从这里读取。**
2. `assemble` 将其中的内容移动或构建到应用目录。
3. 容器启动时由 `run` 启动应用。

| 镜像（UBI 9） | 脚本位置、用户 | `assemble` 从 `/tmp/src` 读取 | 结果位置 | `run` 启动 |
|---|---|---|---|---|
| `nodejs-22`, `nodejs-24` | `/usr/libexec/s2i`, 1001 | `package.json`：`npm install`，如有 `npm run build` 则执行，然后移除开发依赖 | `/opt/app-root/src` | `npm run start` |
| `python-312` | `/usr/libexec/s2i`, 1001 | `requirements.txt`、`setup.py` 或 `pyproject.toml`：`pip install` | `/opt/app-root/src` | `app.sh`，否则 `app.py` |
| `openjdk-17`, `openjdk-21` | `/usr/local/s2i`, 185 | `pom.xml`：Maven 构建 | `/deployments` | `/deployments` 中的 jar |

- 修改 `FROM` 时，脚本位置和用户也要按上表一起修改。
- 设置写在 `RUN .../assemble` **之前**的 `ENV` 中，例如 `ENV NPM_BUILD=compile`（构建脚本名）、`NPM_RUN=dev`（启动脚本）或 `APP_FILE=main.py`。
- 整个目录都会被复制。请在 `.dockerignore` 中写上 `node_modules`、`.git` 和机密文件。

其他镜像规则不同。可以直接阅读脚本了解它做什么（`podman` 用法相同）：

```bash
docker run --rm registry.access.redhat.com/ubi9/nodejs-22:1 cat /usr/libexec/s2i/assemble
```

## 排查工具镜像

在 `FROM` 和容器的 `image` 输入框中会给出建议：

| 镜像 | 包含的工具 |
|---|---|
| `registry.k8s.io/kubectl:v1.37.3` | kubectl |
| `alpine/k8s:1.37.3` | kubectl, curl, nc, ping |
| `nicolaka/netshoot:v0.17` | curl, telnet, ss, nc, dig, ping |
| `curlimages/curl:8.23.0` | curl, nc, ping |
| `busybox:1.37` | telnet, nc, ping |
| `registry.access.redhat.com/ubi9/ubi:latest` | curl, ss |

`registry.k8s.io/kubectl` 没有 shell。kubectl 版本请与集群相差不超过一个次版本。

在集群内部测试网络的临时 Pod：

```bash
kubectl run net --rm -it --image=nicolaka/netshoot:v0.17 --restart=Never -- bash
```

## 输入建议（自动补全）

无需记住各种选项：两个编辑器都会在输入时给出带说明的候选项。

| 按键 | 作用 |
|---|---|
| `↑` `↓` 后按 `Enter` 或 `Tab` | 选择并插入 |
| `Esc` | 关闭 |
| `Ctrl+Space`、`Alt+/`（macOS 为 `Option+/`）或 **建议** 按钮 | 显示建议 |

- Dockerfile：指令、选项、镜像及其实际标签、阶段名称、变量、用户、端口。
- Kubernetes：符合当前位置的键、允许的值、文件中的 ConfigMap、Secret、Service 名称、Dockerfile 中的端口。
- 在可自由填写的位置（镜像、端口、路径），除非用方向键选择，否则 `Enter` 保留你输入的内容。

## 编辑快捷键

编辑方式与常见代码编辑器一致。按 **F1** 或 **⌨ 快捷键** 按钮可查看 Windows/Linux 和 macOS 的全部按键。

- 输入 `"` `'` `` ` `` `(` `[` `{` 自动补全另一半；选中文本后输入即可包围。
- `Tab` / `Shift+Tab` 缩进；先按 `Esc` 再按 `Tab` 离开编辑器。
- `Ctrl/Cmd+/` 注释，`Alt/Option+↑↓` 移动行（加 `Shift` 复制行）。
- 输入 `RUN dnf install -y tel` 会建议 `telnet`；包名随发行版而定（`apt`、`dnf`、`apk`、`pip`、`npm`）。
- 侧边表单中输入的值会立即生效。
- 可在页面顶部选择浅色、深色或跟随系统的主题。
- 侧栏各部分默认折叠（**此文件中的对象** 除外），用 ▾ 展开，顶部有 **全部展开 / 全部折叠**。

## Kubernetes YAML

点击网页编辑器顶部的 **Kubernetes**。填写左侧表单，中间的 YAML 随之改变，注释会保留。

- 支持类型：Deployment, StatefulSet, DaemonSet, Job, CronJob, Service, ConfigMap, Secret, Ingress, Route (OpenShift), PersistentVolumeClaim, PersistentVolume, ServiceAccount, Role, ClusterRole, RoleBinding, ClusterRoleBinding, Namespace, HorizontalPodAutoscaler, NetworkPolicy, PodDisruptionBudget, ResourceQuota, LimitRange
- **扩缩容、网络与限制：** 添加 HPA、PDB、NetworkPolicy 时会自动关联文件中的工作负载。网络规则通过选择方向、对端（Pod、命名空间、IP 段、DNS）和端口添加。会提示缺少 CPU 请求、阻塞节点 drain 的 PDB、未放行 DNS 的出站限制，以及顺序错误的 LimitRange 值。
- **GPU：** 在容器设置中选择 `nvidia.com/gpu`、`amd.com/gpu` 或 Intel，会写入 `limits`。节点选择（nodeSelector）和容忍度有单独的区域。
- **权限（RBAC）：** 在 ServiceAccount 的 **为该账号授权** 中勾选资源和动作，会同时创建 Role（或 ClusterRole）及其绑定。选择 **管理员、开发者或查看者** 时，只添加指向内置 `admin`、`edit`、`view` ClusterRole 的绑定。在 Role 中用复选框修改动作，`apiGroups` 随所选资源调整。资源按组（应用与 Pod、网络、配置与机密、存储、账号）勾选，也可一次全选。`*`、`cluster-admin` 和 Secret 访问会给出提示。
- 检查常见错误：匹配不到任何对象的 selector、缺少资源限制、未指定标签的镜像、引用不存在的对象
- **与 Dockerfile 联动：** `containerPort` 对照 `EXPOSE`，`runAsNonRoot` 对照 `USER`，以及 `command`/`args` 覆盖的内容
- Secret 值以掩码显示，且不会保存在浏览器中。
- **按选择处理：** 勾选后编辑器和问题列表只显示所选对象，修改会写回整个文件；**保存所选** 只保存所选。**删除所选** 和 **全部删除** 会先确认，可撤销。对所选对象：设置命名空间、统一修改标签值（标签、selector、Pod 模板）、统一添加标签。重命名对象时会同步更新引用。
- 连接列表标记 Deployment ↔ Service ↔ Ingress/Route：`✓` 正常，`!` 不匹配，`?` 文件中没有。
- **Helm 图表：** 右侧的 **Helm 图表** 卡片（或下面的命令）把 YAML 生成渲染结果相同的图表。镜像、副本数、资源、主机、容量和 Secret 值放入 `values.yaml`；Secret 的值不会被复制，安装时会要求提供。命名空间交给 `helm install -n`，`Namespace` 对象不放入图表。
- **选择放入 values 的值。** 在"放入 values.yaml 的值"中勾选安装时需要能修改的内容：推荐项（镜像、副本数、资源、主机、容量、Service 类型），或任意对象的任意普通值（可按名称或值筛选），其余保留在模板中。命令行使用 `--values recommended|all|none`、`--param Deployment/web:spec.template.spec.containers.0.env.0.value`（可重复）和 `--list`（查看全部选项）。Secret 的值始终在安装时提供。
- **Chart.yaml 与 values.yaml。** `Chart.yaml` 保存图表信息：名称、版本、`appVersion` 和描述（在卡片中设置，或用 `--chart-name`、`--chart-version`、`--app-version`、`--description`）。`values.yaml` 保存安装时可修改的值。镜像标签可以跟随 `appVersion`（卡片中的复选框，或 `--tag-from-app-version`），此时 `values.yaml` 中的标签留空，图表使用 `appVersion`。卡片会列出图表的所有文件及其用途，并显示所点击文件的内容。

```bash
containereditor k8s new Deployment
```

```bash
containereditor k8s helm k8s.yaml --chart-name shop --chart-version 1.0.0 --out shop-1.0.0.tgz
```

该命令也可输出到目录（`--out shop`），目录非空时不加 `--force` 不会覆盖。安装：`helm install shop ./shop-1.0.0.tgz --set dbSecret.password=…`。

```bash
containereditor k8s validate k8s.yaml --dockerfile Dockerfile
```

这些是常见错误检查，并非完整的集群模式校验。编辑器不会连接集群。

## 命令行

| 命令 | 说明 |
|---|---|
| `validate [文件]` | 语法和最佳实践检查（`--strict`、`--json`） |
| `check [文件]` | 检查 `FROM` 镜像是否存在并给出平台表；`--platform` 指定的平台不支持时失败 |
| `preview [文件]` | 查看阶段和最终镜像（`--online` 读取基础镜像设置） |
| `new [模板]` | `node`、`go`、`python`、`java`、`gradle`、`rust`、`s2i`、`windows`、`blank` |
| `add` / `set` / `remove` / `from` | 编辑指令，例如 `set Dockerfile ENV NODE_ENV=production` |
| `stage add\|remove\|rename\|split\|extract` | 阶段操作 |
| `build [文件]` | 用 Docker/Podman 构建（`--dry-run` 仅显示命令） |
| `k8s helm [文件]` | 由 Kubernetes YAML 生成 Helm 图表（`--chart-name`、`--chart-version`、`--out 目录\|文件.tgz`） |
| `serve` | 启动网页编辑器（`--allow-registry-admin`：运行中管理仓库） |

省略文件时依次查找 `Dockerfile`、`Containerfile`。全部选项见 `containereditor --help --lang zh`。退出码：`0` 正常，`1` 发现问题，`2` 用法错误，`3` 构建失败。

## 构建结果在哪里

| `--output` | 结果 | 位置 |
|---|---|---|
| `image`（默认） | 以 `--tag` 命名的镜像 | 引擎的本地镜像存储；Docker Desktop、Podman machine 时位于虚拟机内 |
| `archive` | 供 `docker load` 使用的 `.tar` | `--dest` 指定的文件 |
| `folder` | 最终阶段的文件 | `--dest` 指定的目录 |

构建**开始前**就会显示位置。不会覆盖已有文件和非空目录（CLI 可用 `--force`）。原始 Dockerfile 不会被修改。

## 平台支持

| 主机 | 工具与测试 | CI 实际构建 |
|---|---|---|
| Linux amd64 / arm64 | 支持 | 已验证 |
| Windows amd64 | 支持 | 已验证（Windows 容器：镜像、归档） |
| Windows arm64 | 支持 | 未验证（CI 运行器没有 Docker） |

- Linux 镜像需要 Linux 引擎，Windows 镜像需要 Windows Docker 守护进程。
- Windows 守护进程不支持导出到目录。
- 构建其他 CPU 架构需要 QEMU 模拟。
- Podman 在 CI 中以 Linux rootless（amd64、arm64）方式测试。

## 限制

- 预览不执行构建，看不到 `RUN` 创建的文件和用户。
- 检查规则为本项目自定义，无法发现 Docker/Podman 的所有错误。
- 私有镜像需要登录后才能检查（见私有镜像仓库）。
- 只连接常见的公共仓库。自建仓库：`CONTAINEREDITOR_REGISTRIES=harbor.example.com containereditor check`
- Docker Hub 限制匿名请求次数。
- 通过表单或 `set` 修改 `ARG`/`ENV` 时，该指令内的注释和引号形式可能改变。

## 安全

构建会在你的机器上执行 Dockerfile 中的命令。浏览器构建默认关闭，需要 `--allow-build`、输出网址中的令牌，且限制在工作目录内。详见 [SECURITY.zh-CN.md](SECURITY.zh-CN.md)。

## 许可证

[Apache-2.0](LICENSE) © 2026 beomzh
