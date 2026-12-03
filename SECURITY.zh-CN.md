# 安全策略

[English](SECURITY.md) | [한국어](SECURITY.ko.md) | 简体中文 | [日本語](SECURITY.ja.md)

## 报告漏洞

请**不要**创建公开 issue。请使用本仓库的 **Security → Report a vulnerability** 私密报告，并附上版本、操作系统与架构、复现步骤。

## 支持的版本

1.0 之前只为最新的次版本提供安全修复。

## 安全模型

| 方面 | 行为 |
|---|---|
| 网络暴露 | 监听 `127.0.0.1`，拒绝其他 `Host` 名称。在容器镜像中（`CONTAINEREDITOR_CONTAINER=1`）监听容器的所有接口，请以 `-p 127.0.0.1:4173:4173` 发布端口。 |
| 远程访问 | 命令行和 `docker run` 默认关闭，**compose 文件默认开启**。`--allow-host` 或 `--allow-any-ip` 会监听所有 IPv4 接口，只接受 localhost、指定的 `Host` 名称和（`--allow-any-ip` 时）IPv4 地址，拒绝其他域名，且没有密码时拒绝启动。所有请求都需要 HTTP Basic 认证（`CONTAINEREDITOR_USER`、`CONTAINEREDITOR_PASSWORD` 至少 8 位）；失败 10 次的地址需等待一分钟。未加 `--allow-remote-build` 时仅允许本机构建。 |
| 浏览器构建 | 默认关闭，需 `--allow-build`；需要随机令牌（经 URL 片段传递，以自定义请求头发送），拒绝其他来源，仅接受 JSON。 |
| 路径 | 浏览器构建的上下文和目标位置（跟随符号链接后）必须在 `--workspace` 内；不覆盖已有文件和非空目录。 |
| 命令执行 | 不经 shell 启动 Docker/Podman；Dockerfile 写入临时文件，构建后删除。 |
| 对外请求 | 在检查镜像时（含 `preview --online`）以及在编辑器中输入镜像标签时（标签建议），经 HTTPS 访问：`FROM` 中的已知公共仓库、其令牌服务、用于标签建议的 Docker Hub。其他主机仅在列入 `CONTAINEREDITOR_REGISTRIES` 时才会访问。无遥测。 |
| 凭据 | 仓库登录信息只从 `CONTAINEREDITOR_AUTH_FILE` 指定的文件读取并保存在内存中，不写入日志、不发送给浏览器，仅通过 HTTPS 发送给对应仓库（及其登录服务）。此时能使用编辑器的人可以查询该账号可读的镜像信息（包括环境变量设置），请使用只读账号。构建时仍使用 Docker/Podman 自身的配置。 |
| 仓库管理 | 以 `--allow-registry-admin` 启动才开启。需要单独的令牌（启动时打印，不放在网址中），拒绝其他来源，只接受 JSON。仅保存服务器能连接且登录成功的仓库。密码不写日志、不返回。`CONTAINEREDITOR_REGISTRY_FILE` 以 base64 编码（非加密）、权限 600 保存。持有管理员令牌的人可让服务器访问任意主机。 |
| 依赖 | 仅一个运行时包 `yaml`（ISC，自身无依赖），由 lock 文件固定。 |
| 日志 | 输出到 stderr；设置 `CONTAINEREDITOR_LOG_FILE` 时同时写入文件（权限 600，按大小轮转）。包含镜像名称和客户端地址，绝不包含密码或令牌。含令牌的控制台启动信息不写入文件。 |
| 服务器文件 | 仅在使用 `--allow-files` 时开启。能登录的人可以读写工作目录下的 Dockerfile、YAML、JSON 文件（可能包含 Secret）。不跟随符号链接，拒绝其他文件名，写入需要自定义请求头和同源。 |
| Helm | 仅在使用 `--allow-helm` 时开启。服务器对页面发送的文件运行 `helm lint` 和 `helm template`：只接受图表文件（`Chart.yaml`、`values.yaml`、`templates/…`, `crds/…`, `charts/…`，最多 200 个文件、1 MB），在会被删除的临时目录中，使用精简环境且不连接集群（拒绝引用自身以外内容的 `values.schema.json`），最长 20 秒，一次一个；请求需要自定义请求头和同源。模板对 Helm 来说就是代码，因此能使用编辑器的人可以让 Helm 渲染自己写的内容。 |
| Kubernetes YAML | 仅编辑文件，不连接任何集群。含 Secret 的文档不会在浏览器中自动保存。 |

## 无法防护的情况

- 远程访问使用明文 HTTP：网络途中的他人可以读取密码（每个请求都会发送）和编辑内容。只有一个用户，密码规则仅限长度。
- **构建会执行 Dockerfile 中的命令。** 只构建可信文件。
- 挂载 `/var/run/docker.sock` 会让容器完全控制宿主机。
- 如果发布容器端口时省略 `127.0.0.1:`，其他机器可以访问编辑器并伪造 `Host` 名称。
- 工作目录限制仅针对本工具选择的路径，不限制引擎内部的构建行为。
- 加入 `CONTAINEREDITOR_REGISTRIES` 的主机，在检查任何文件时都可能被访问。
- 拿到含令牌网址且能访问本地端口的人可以在工作目录中构建，请勿分享。
- 同一台机器上能访问 `localhost` 的其他用户可以使用镜像检查；构建仍需令牌。
