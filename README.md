# <img src="public/logo.svg" alt="" width="40" align="top"> Container Editor

[![CI](https://github.com/beomzh/containereditor/actions/workflows/ci.yml/badge.svg)](https://github.com/beomzh/containereditor/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

English | [한국어](README.ko.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

Write and edit a **Dockerfile / Containerfile**, check it, see what the image will look like, and build it — in the browser or from the command line. One third-party package (`yaml`). It also edits **Kubernetes YAML** and checks it against your Dockerfile.

## Quick start

You only need Docker, installed and running. The commands are the same on Linux, macOS and Windows.

### 1. Get the editor (once)

```bash
docker build -t containereditor https://github.com/beomzh/containereditor.git#main
```

It takes a minute or so. You do not need to download or clone anything.

### 2. Start it

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 containereditor
```

Leave this terminal open. `Ctrl+C` stops the editor.

### 3. Open it in your browser

Go to **http://localhost:4173**. A sample Dockerfile is already there.

- **Open** loads your own Dockerfile; or just type in the middle.
- **① Check images** tells you whether each `FROM` image exists.
- The right side shows what the image will look like.
- **Save** downloads the file.

### If it does not work

| What you see | What to do |
|---|---|
| `Cannot connect to the Docker daemon` | Start Docker. On Linux, `permission denied` means: use `sudo docker …` |
| `port is already allocated` / `address already in use` | Use another port: `-p 127.0.0.1:8080:4173`, then open http://localhost:8080 |
| The page does not load | Check that the terminal from step 2 is still running |

## How to use it

1. Choose **Dockerfile** or **Kubernetes** at the top.
2. Pick a template under **New…**, or **Open** / drop your file.
3. Change values in the forms on the left (click a section to unfold it), or type in the editor. Both stay in step.
4. Read the list under the editor; click an item to jump to its line.
5. Press **Check images** to see whether each image and tag exist. A spinner shows which are still being asked.
6. Press **Save** to download the file.

**"There is no image for linux/amd64"** means the image exists, but only for other platforms. A Windows image such as `mcr.microsoft.com/windows/nanoserver` needs `windows/amd64`: use the **Switch platform** button under the message, or the **Platform** list at the top.

The **Help** button in the editor explains the same things, and `containereditor help` lists every command, option and environment variable.

## Optional: work with files in your folder

Check the `Dockerfile` in the current folder:

```bash
docker run --rm -v "$PWD:/work" containereditor validate
```

**Build from the editor.** Linux:

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 \
  -v "$PWD:/work" --user "$(id -u):$(id -g)" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  containereditor serve --allow-build
```

macOS or Windows with Docker Desktop (PowerShell: write it on one line and use `${PWD}`):

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 -v "$PWD:/work" -v /var/run/docker.sock:/var/run/docker.sock --group-add 0 containereditor serve --allow-build
```

Open the whole address it prints (it ends in `#token=…`), then use the **② Build** tab. For the result choose **Local image** or **Image file (.tar)**.

> **The Docker socket gives full control of the host.** Mount it only to build, and build only files you trust. Keep `127.0.0.1:` in `-p`, or others on your network can reach the editor.

## Start with Podman

The same image works with Podman (use the same address as above).

```bash
podman build -t containereditor https://github.com/beomzh/containereditor.git#main
```

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 containereditor
```

**Check a file in the current folder** (rootless). `:Z` is for SELinux; run it in a project folder, not your home folder:

```bash
podman run --rm --userns=keep-id --user "$(id -u):$(id -g)" -v "$PWD:/work:Z" containereditor validate
```

**Server whose IP changes, kept running.** Choose your own password, open the printed address with `SERVER-IP` replaced, and sign in as `admin`:

```bash
podman run -d --restart=always --init --name containereditor -p 4173:4173 \
  -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip
```

```bash
podman logs containereditor
```

To start it again after a reboot: `systemctl --user enable podman-restart` and `loginctl enable-linger "$USER"`. With `firewalld`, open the port with `sudo firewall-cmd --add-port=4173/tcp`.

Building images is not available inside this container with Podman. To build, install with npm and use `containereditor build --engine podman`.

## Run with Compose

The Compose files **open the editor to other computers** (port 4173, plain HTTP). Set `CONTAINEREDITOR_PASSWORD` in `.env` before starting: without it the editor does not start. For this machine only, set `EDITOR_BIND=127.0.0.1` and `EDITOR_SERVE_ARGS=" "`.

**After an update, `down` first.** `up -d --build` alone builds the new image but keeps the old container running. The version next to the name at the top (hover for the start time) shows what is really running:

```bash
podman-compose -f podman-compose.yaml down
```

```bash
podman-compose -f podman-compose.yaml up -d --build
```

Compose files for Docker and Podman are in `deploy/compose/`. Run these from your own copy of the repository:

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

`podman-compose` failing with `aardvark-dns ... Address already in use` means the host runs its own DNS server. The Podman file uses the default network to avoid it; if you saw the error with an older copy, run `down`, update, and start again.

Open http://localhost:4173. Addresses and tokens are in the logs (use `podman` and the Podman file there):

```bash
docker compose -f docker-compose.yaml logs
```

Settings go in `.env` (every line is explained there): language, registries, access from other computers, tokens. From other computers, set `CONTAINEREDITOR_PASSWORD`. A login file or a private CA goes in `config/`; the editor runs as user 1000, so let it read them:

```bash
sudo chown 1000 config/auth.json            # Docker on Linux, rootful Podman
podman unshare chown 1000 config/auth.json  # rootless Podman
```

Stop with `down` in place of `up -d --build`. Registries added in the web editor stay in the `registry-data` volume until `down -v`.

## Files on the server

Start with `--allow-files` and the **Server files** button opens, saves and downloads Dockerfile and YAML/JSON files of one folder on the server (`--workspace`; `/work` in the container). Mount your folder there. The editor runs as user 1000, so give it the folder first:

```bash
mkdir -p work && sudo chown -R 1000:1000 work
```

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/work:/work:Z" containereditor serve --allow-any-ip --allow-files
```

Compose mounts `deploy/compose/work` (or `EDITOR_WORK_DIR`); add `--allow-files` to `EDITOR_SERVE_ARGS`. Only files directly in the folder are listed, symbolic links are not followed, and replacing a file asks first. The **Open** and **Save** buttons in the header still use your own computer.

**Panels:** drag the bars beside the editor to resize the side panels, press `‹` `›` to fold them, and double-click a bar to reset.

## Environment variables

Settings are environment variables. Put them before the command, or **before the image name** with `-e`:

```bash
CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor serve
podman run --rm --init -p 127.0.0.1:4173:4173 -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor
```

Anything after the image name is given to the editor, not to the environment: `containereditor serve set ENV X=Y` is refused with a message.

| Variable | Meaning |
|---|---|
| `CONTAINEREDITOR_REGISTRIES` | Extra registry hosts to contact, comma separated (`host` or `host:port`) |
| `CONTAINEREDITOR_AUTH_FILE` | Login file written by `podman login --authfile` |
| `CONTAINEREDITOR_REGISTRY_FILE` | File that keeps registries added in the web editor |
| `CONTAINEREDITOR_ADMIN_TOKEN` | Fixed registry admin token (16+ characters) |
| `CONTAINEREDITOR_USER` | Sign-in user name (default `admin`) |
| `CONTAINEREDITOR_PASSWORD` | Sign-in password, 8+ characters (required for remote access) |
| `NODE_EXTRA_CA_CERTS` | PEM file of a private CA |
| `CONTAINEREDITOR_LANG` | Default language: `en`, `ko`, `zh`, `ja` |
| `CONTAINEREDITOR_LOG_FILE` | Also write logs to this file (off by default) |
| `CONTAINEREDITOR_LOG_MAX_SIZE` | Rotate the log file at this size (default 10m) |
| `CONTAINEREDITOR_LOG_MAX_FILES` | Rotated files to keep (default 5) |

### Logs

The editor logs image checks, registry changes (with the client address), refused admin tokens, builds and errors. Passwords and tokens are not logged. Set a file to keep them; it is rotated by size (`editor.log` → `editor.log.1` …) and readable by its owner only.

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_LOG_FILE=/data/logs/containereditor.log \
  containereditor serve --allow-any-ip
```

Compose already writes `/data/logs/containereditor.log` (10 MB, 5 older files) and limits the console log. To read it:

```bash
podman exec containereditor tail -f /data/logs/containereditor.log
```

```bash
cd deploy/compose && podman-compose -f podman-compose.yaml exec containereditor tail -f /data/logs/containereditor.log
```

## Without Docker (npm)

Needs Node.js 22 or later.

```bash
npm install -g github:beomzh/containereditor#v0.10.0
```

```bash
containereditor serve
```

Then open http://localhost:4173. More commands are under [Command line](#command-line).

## Use from another computer

By default only the machine running it can open the editor.

**SSH tunnel** (nothing to change; encrypted). Run on your own computer, then open http://localhost:4173:

```bash
ssh -N -L 4173:localhost:4173 user@server
```

**Server whose IP changes (DHCP).** `--allow-any-ip` accepts requests to any IPv4 address, so you do not list it. Open the printed address with `SERVER-IP` replaced by the server's current IP:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-any-ip
```

Other computers have to sign in: set `CONTAINEREDITOR_PASSWORD` (8+ characters); the user name is `admin` unless `CONTAINEREDITOR_USER` says otherwise. Domain names are still refused unless listed with `--allow-host`.

**Open it to the network.** Replace `192.168.0.10` with the address or name of your server, as you will type it in the browser. With Docker:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10
```

With npm (a version that has `--allow-host`):

```bash
CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10
```

- Open the **From another computer** address it prints. The browser asks for the user name and password.
- With a password set, every request needs it, from this machine too. After 10 wrong passwords an address has to wait a minute.
- Building stays limited to the server itself; with Docker that means it is off remotely. `--allow-remote-build` (with `--allow-build`) allows it, which lets anyone with the address run commands.
- With `-p 8080:4173`, replace the port in the printed address with 8080.
- **Traffic is plain HTTP.** Use it only on a network you trust, or put an HTTPS reverse proxy in front.

## Private registries

### Add or remove a registry while running

No restart is needed when the editor was started with `--allow-registry-admin`:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin
```

```bash
podman logs containereditor
```

1. Open the web editor and press **Registries**.
2. Enter the **registry admin token** from the log.
3. Enter the host (such as `registry.example.com:5000`), plus user name and password for private images, then **Verify and add**. The server connects and logs in first; only what works is saved.
4. Remove one with **Delete** in the same window.

- Each listed registry shows whether the editor reaches it: the address its name resolves to (DNS), the answer and the login. If the name is not found, the DNS servers in use are shown.
- Anyone with the admin token can make the server contact any host and store logins. Share it like a password.
- Over plain HTTP a password typed on another computer is not encrypted. Prefer an SSH tunnel or HTTPS, and a read-only account.
- The registry file holds passwords base64 encoded, not encrypted (readable by its owner only).
- A new admin token is printed at each start unless `CONTAINEREDITOR_ADMIN_TOKEN` is set.

### Registry with a private certificate

If the check says the certificate is not trusted, give the CA certificate (PEM) when starting; it cannot be added while running. On a host that already pulls from the registry it is often in `/etc/containers/certs.d/<host:port>/`. Copy it to `ca.pem`:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/ca.pem:/run/ca.pem:ro,Z" -e NODE_EXTRA_CA_CERTS=/run/ca.pem \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin
```

### Settings given at start

Public images need no login. A private repository does, both to check it here and for your cluster to pull it.

To let "Check images" read private images, write a login file (use an account that can only read):

```bash
podman login --authfile ./auth.json harbor.example.com
```

Then give the file to the command line or the server:

```bash
CONTAINEREDITOR_AUTH_FILE=./auth.json containereditor check Dockerfile
```

With the editor in a container (rootless Podman; with Docker use `--user "$(id -u)"` instead of `--userns`):

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 --userns=keep-id:uid=1000,gid=1000 \
  -v "$PWD/auth.json:/run/auth.json:ro,Z" -e CONTAINEREDITOR_AUTH_FILE=/run/auth.json containereditor
```

On Kubernetes, put the file in a Secret and add these parts to the Deployment:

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

- Only registries in the file are used with a login, over HTTPS. For your own CA set `NODE_EXTRA_CA_CERTS=/path/ca.pem`.
- Docker Desktop keeps passwords in the system keychain, which cannot be read; use `podman login --authfile` or an `auth.json` containing the password. Delete the file when you no longer need it, and never commit it.
- A successful check means the editor can read the image. Whether your cluster nodes can pull it also depends on their network and `imagePullSecrets`.

## Run on Kubernetes

Manifests are in [`deploy/kubernetes/`](deploy/kubernetes). The server runs in the cluster and you open it from your own computer. Replace `registry.example.com` with your registry.

### 1. Put the image in a registry

```bash
podman build -t registry.example.com/containereditor:v0.10.0 https://github.com/beomzh/containereditor.git#v0.10.0
```

```bash
podman login registry.example.com
```

```bash
podman push registry.example.com/containereditor:v0.10.0
```

If the registry is private, create a pull Secret and uncomment `imagePullSecrets` in the manifest:

```bash
kubectl create secret docker-registry regcred --docker-server=registry.example.com --docker-username=USER --docker-password=PASSWORD
```

### 2. Choose how your computer reaches it

| Your situation | Manifest | Address in the browser | Sign-in |
|---|---|---|---|
| Your computer has `kubectl` | `port-forward.yaml` | `http://localhost:4173` | not needed |
| Only a server has `kubectl` | `port-forward.yaml` + SSH | `http://localhost:4173` | not needed |
| Browser only, no domain | `nodeport.yaml` | `http://NODE-IP:30417/` | required |
| Browser only, with a domain | `ingress.yaml` | `https://editor.example.com/` | required |

### 3. The sign-in (nodeport and ingress)

Create the user name and password **before** applying the manifest:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/create-login.sh
```

```bash
sh create-login.sh
```

The script creates the Secret and prints the sign-in (`-n namespace`, `--show` to read it again, `--rotate` for a new password and a restart). The user is `admin` and the password random unless you give `LOGIN_USER` and `LOGIN_PASSWORD`. It needs a POSIX shell (Linux, macOS, WSL or Git Bash). Without the script:

```bash
kubectl create secret generic containereditor-login --from-literal=username=admin --from-literal=password='change-this-password'
```

Limit who can read Secrets. The browser asks for the sign-in when you open the address.

### 4. Apply and connect

Download the manifest you chose (here `nodeport.yaml`), change the image (and host name), then apply it:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/nodeport.yaml
```

```bash
kubectl apply -f nodeport.yaml
```

**A. Your computer has `kubectl`**

```bash
kubectl port-forward service/containereditor 4173:4173
```

Open `http://localhost:4173`. Keep the command running.

**B. Only a server has `kubectl`**

On the server:

```bash
kubectl port-forward service/containereditor 4173:4173
```

On your computer, in another terminal:

```bash
ssh -N -L 4173:127.0.0.1:4173 user@SERVER
```

Then open `http://localhost:4173` on your computer. Do not use `port-forward --address 0.0.0.0`: it would expose the editor without a token.

**C. Browser only, no domain**

```bash
kubectl get nodes -o wide
```

Use the `INTERNAL-IP` (or `EXTERNAL-IP`) that your computer can reach, port `30417`. Firewalls must allow that port.

**D. Browser only, with a domain**

Change `editor.example.com` in `ingress.yaml`, create the TLS Secret named there and point DNS at the ingress controller. On OpenShift, delete the Ingress part and the `runAsUser` line, set the same name in `--allow-host`, and create a Route:

```bash
oc create route edge containereditor --service=containereditor --port=http --hostname=editor.apps.example.com
```

### 5. If it does not work

| What you see | Check |
|---|---|
| `401` | Wrong or missing user name and password. |
| `429` | Too many wrong passwords. Wait a minute. |
| `403 forbidden host` | The name in the address is not the one in `--allow-host`. |
| `ImagePullBackOff` | Image name, registry reachability from the nodes, and `imagePullSecrets` (`kubectl describe pod -l app.kubernetes.io/name=containereditor`) |
| Connection timeout | Firewall, the node IP, and `kubectl get pod,svc` |

Inside Kubernetes the editor cannot build images (there is no Docker socket). Editing and checks work.

## Write a Helm chart

The **Helm** tab is an editor for the files of a chart: `Chart.yaml`, `values.yaml` and the templates. Start from a new chart (a Deployment and a Service) or press **From Kubernetes YAML** to take the YAML of the Kubernetes page, add files with **Add files** or by dropping them, and download the chart as `.tgz`.

An existing chart opens too: **Open chart (.tgz)**, **Open folder**, or drop either on the page. Every text file keeps its path; packed subcharts (`charts/*.tgz`) are unpacked into folders; binary files and files over 256 KB are listed as left out and are not in the download (at most 200 files).

The editor checks what it can without Helm: YAML and the fields of `Chart.yaml`, unclosed `{{ }}`, a missing `end`, a template that is not defined, and `.Values` entries that `values.yaml` does not have. For the real thing, start the server with `--allow-helm`: **Lint** and **Render** then run `helm lint` and `helm template` (the image includes Helm) and show the answer, with the problems tied to the file and line.

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --allow-helm
```

With `--allow-helm` the server runs Helm on the files you send: only chart files (text files with plain names inside the chart) of at most 1 MB, in a temporary folder, without a cluster and one run at a time. Set it in Compose by adding `--allow-helm` to `EDITOR_SERVE_ARGS`.

## Web editor

| Area | What it does |
|---|---|
| Editor | Syntax colouring, problem lines, click a message to jump to it |
| Stages and settings (left) | Change `FROM`; add, edit, delete `ARG` `ENV` `LABEL` `USER` `WORKDIR` `EXPOSE` `CMD` `ENTRYPOINT`; add, delete, split or export stages |
| Result | Stage flow, final process, user, environment, ports, copied files, layers, `--build-arg` trial |
| Compatibility | Which base images exist for linux/amd64, linux/arm64, windows/amd64, windows/arm64 |
| Build | Real build, with the result location shown before and after |

Language: English (default), 한국어, 简体中文, 日本語.

## Building with S2I images

S2I (Source-to-Image) images already know how to build a language. Choose **S2I** under **New…** (or `containereditor new s2i`):

```dockerfile
FROM registry.access.redhat.com/ubi9/nodejs-22:1
COPY --chown=1001:0 . /tmp/src
RUN /usr/libexec/s2i/assemble
EXPOSE 8080
USER 1001
CMD ["/usr/libexec/s2i/run"]
```

1. `COPY` puts your folder into **`/tmp/src`**. This is where `assemble` reads from.
2. `assemble` moves or builds what is there into the application folder.
3. `run` starts the application when the container starts.

| Image (UBI 9) | Scripts, user | `assemble` reads from `/tmp/src` | Result | `run` starts |
|---|---|---|---|---|
| `nodejs-22`, `nodejs-24` | `/usr/libexec/s2i`, 1001 | `package.json`: `npm install`, `npm run build` if present, then removes dev dependencies | `/opt/app-root/src` | `npm run start` |
| `python-312` | `/usr/libexec/s2i`, 1001 | `requirements.txt`, `setup.py` or `pyproject.toml`: `pip install` | `/opt/app-root/src` | `app.sh`, else `app.py` |
| `openjdk-17`, `openjdk-21` | `/usr/local/s2i`, 185 | `pom.xml`: Maven build | `/deployments` | the jar in `/deployments` |

- Change `FROM`, and also change the script folder and user to match the table.
- Settings go in `ENV` **before** `RUN .../assemble`, for example `ENV NPM_BUILD=compile` (build script name), `NPM_RUN=dev` (script to start) or `APP_FILE=main.py`.
- The whole folder is copied. Add a `.dockerignore` with `node_modules`, `.git` and secrets.

The other images have their own rules. To see what a script does, read it (`podman` works the same way):

```bash
docker run --rm registry.access.redhat.com/ubi9/nodejs-22:1 cat /usr/libexec/s2i/assemble
```

## Tool images

Suggested in `FROM` and container `image` fields:

| Image | Contains |
|---|---|
| `registry.k8s.io/kubectl:v1.37.3` | kubectl |
| `alpine/k8s:1.37.3` | kubectl, curl, nc, ping |
| `nicolaka/netshoot:v0.17` | curl, telnet, ss, nc, dig, ping |
| `curlimages/curl:8.23.0` | curl, nc, ping |
| `busybox:1.37` | telnet, nc, ping |
| `registry.access.redhat.com/ubi9/ubi:latest` | curl, ss |

`registry.k8s.io/kubectl` has no shell. Keep kubectl within one minor version of your cluster.

A temporary Pod to test the network from inside the cluster:

```bash
kubectl run net --rm -it --image=nicolaka/netshoot:v0.17 --restart=Never -- bash
```

## Suggestions while typing

You do not need to memorise the options: both editors suggest them as you type, each with a short description.

| Key | Action |
|---|---|
| `↑` `↓`, then `Enter` or `Tab` | choose and insert |
| `Esc` | close |
| `Ctrl+Space`, `Alt+/` (`Option+/` on macOS), or **Suggest** | show suggestions |

- Dockerfile: instructions, options, images and their real tags, stage names, variables, users, ports.
- Kubernetes: keys that fit the position, allowed values, names of ConfigMaps, Secrets and Services in the file, ports from your Dockerfile.
- Where any value is allowed (image, port, path), `Enter` keeps what you typed unless you pick a suggestion with the arrows.

## Editing keys

The editors behave like common code editors. Press **F1** or **⌨ Shortcuts** to see every key for Windows/Linux and macOS.

- Typing `"` `'` `` ` `` `(` `[` `{` adds the pair; with text selected it surrounds it.
- `Tab` / `Shift+Tab` indent; `Esc` then `Tab` leaves the editor.
- `Ctrl/Cmd+/` comments lines, `Alt/Option+↑↓` moves them (add `Shift` to duplicate).
- `RUN dnf install -y tel` suggests `telnet`; package names follow the distribution (`apt`, `dnf`, `apk`, `pip`, `npm`).
- Values typed in the side forms are applied immediately.
- Light, dark or system theme: choose it in the header.
- Side panel sections start folded (except **Objects in this file**) and open with ▾; **Expand all / Collapse all** at the top.

## Kubernetes YAML

Open **Kubernetes** at the top of the web editor. Fill in the form on the left; the YAML in the middle changes with it, and your comments are kept.

- Kinds: Deployment, StatefulSet, DaemonSet, Job, CronJob, Service, ConfigMap, Secret, Ingress, Route (OpenShift), PersistentVolumeClaim, PersistentVolume, ServiceAccount, Role, ClusterRole, RoleBinding, ClusterRoleBinding, Namespace, HorizontalPodAutoscaler, NetworkPolicy, PodDisruptionBudget, ResourceQuota, LimitRange.
- **Scaling, network and limits:** an autoscaler, disruption budget or network policy added to a file applies to the workload already in it. Network rules are added by choosing direction, peer (Pods, namespace, IP range, DNS) and port. Checks cover missing CPU requests, budgets that block node drains, outbound rules without DNS, and limit values out of order.
- **GPU:** pick `nvidia.com/gpu`, `amd.com/gpu` or Intel in a container's settings; it is written to `limits`. Node selector and tolerations are in their own sections.
- **Permissions (RBAC):** on a ServiceAccount, open **Give this account permissions**, tick resources and actions, and the Role (or ClusterRole) and its binding are created. Or pick **Administrator**, **Developer** or **Viewer** to add only a binding to the built-in `admin`, `edit` or `view` ClusterRole. In a Role, actions are checkboxes and `apiGroups` follows the ticked resources. Resources are grouped (apps and Pods, network, settings and secrets, storage, accounts) with one box per group and one for all. Wildcards, `cluster-admin` and Secret access are pointed out.
- Finds common mistakes: selectors that match nothing, missing resource limits, untagged images, references to missing objects.
- **Linked with your Dockerfile:** `containerPort` against `EXPOSE`, `runAsNonRoot` against `USER`, and what `command`/`args` replace.
- Secret values are shown masked and are never saved in the browser.
- **Choose objects** with the checkboxes: the editor and the problem list show only the checked ones, edits are written back into the whole file, and **Save selected** writes only those. **Delete selected** and **Delete all** ask first and can be undone. For the chosen ones: set one namespace, change a label value everywhere (labels, selectors, Pod templates), or add a label. Renaming an object updates the references to it.
- The connection list marks Deployment ↔ Service ↔ Ingress/Route: `✓` fine, `!` mismatch, `?` not in the file.
- **Helm chart:** the **Helm chart** card on the right (or the command below) turns the YAML into a chart that renders to the same objects. Images, replicas, resources, hosts, sizes and Secret values go to `values.yaml`; Secret values are never copied, so the install asks for them. The namespace is left to `helm install -n`, and `Namespace` objects are not in the chart.
- **Choose the values.** Under "Values in values.yaml" tick what people should be able to change at install: the recommended ones (images, replicas, resources, hosts, sizes, Service type), or any plain value of any object (filter by name or value); the rest stays in the templates. On the command line: `--values recommended|all|none`, `--param Deployment/web:spec.template.spec.containers.0.env.0.value` (repeatable) and `--list` to see every choice. Secret values are always asked for.
- **Chart.yaml and values.yaml.** `Chart.yaml` holds the facts about the chart: name, version, `appVersion` and description (set them in the card, or with `--chart-name`, `--chart-version`, `--app-version`, `--description`). `values.yaml` holds what people change at install. The image tag can follow `appVersion` (the card's checkbox, or `--tag-from-app-version`): `values.yaml` then has an empty tag and the chart uses `appVersion`. The card lists every file of the chart with what it is for, and shows the one you click.

```bash
containereditor k8s new Deployment
```

```bash
containereditor k8s helm k8s.yaml --chart-name shop --chart-version 1.0.0 --out shop-1.0.0.tgz
```

The command also writes a folder (`--out shop`) and refuses to overwrite one that is not empty without `--force`. Install it with `helm install shop ./shop-1.0.0.tgz --set dbSecret.password=…`.

```bash
containereditor k8s validate k8s.yaml --dockerfile Dockerfile
```

These are checks for common mistakes, not full cluster schema validation. The editor never connects to a cluster.

## Command line

| Command | Description |
|---|---|
| `validate [file]` | Syntax and best-practice checks (`--strict`, `--json`) |
| `check [file]` | `FROM` images exist? Platform table. `--platform linux/amd64,linux/arm64` fails if one is unsupported |
| `preview [file]` | Stages and the resulting image (`--online` reads base image settings) |
| `new [template]` | `node`, `go`, `python`, `java`, `gradle`, `rust`, `s2i`, `windows`, `blank` |
| `add` / `set` / `remove` / `from` | Edit instructions, for example `set Dockerfile ENV NODE_ENV=production` |
| `stage add\|remove\|rename\|split\|extract` | Work with stages |
| `build [file]` | Build with Docker or Podman (`--dry-run` shows the commands) |
| `k8s helm [file]` | Make a Helm chart from Kubernetes YAML (`--chart-name`, `--chart-version`, `--out DIR\|FILE.tgz`) |
| `serve` | Start the web editor (`--allow-registry-admin`: manage registries while running) |

`file` defaults to `Dockerfile`, then `Containerfile`. Use `--lang ko|zh|ja` or `CONTAINEREDITOR_LANG`. `containereditor --help` lists every option. Exit codes: `0` ok, `1` problems found, `2` usage error, `3` build failed.

## Where the build result goes

| `--output` | Result | Location |
|---|---|---|
| `image` (default) | Image tagged `--tag` | The engine's local image store. With Docker Desktop or Podman machine it is inside a VM |
| `archive` | `.tar` for `docker load` / `podman load` | The file given by `--dest` |
| `folder` | Files of the final stage | The folder given by `--dest` |

The location is printed **before** the build starts. Existing files and non-empty folders are not overwritten (CLI: `--force` to allow). Your Dockerfile is not modified.

```bash
containereditor build --output folder --dest out/rootfs
```

## Platform support

| Host | Tool and tests | Real build in CI |
|---|---|---|
| Linux amd64 | yes | yes |
| Linux arm64 | yes | yes |
| Windows amd64 | yes | yes (Windows containers: image, archive) |
| Windows arm64 | yes | no (the CI runner has no Docker) |

- Linux images need a Linux engine; Windows images need a Windows Docker daemon.
- The Windows daemon cannot extract to a folder.
- Building for another CPU architecture needs QEMU emulation.
- Podman is exercised in CI on Linux (rootless, amd64 and arm64).

## Limits

- The preview reads the file without building: files and users made by `RUN` are not shown.
- Checks are this project's own rules; they do not catch every Docker/Podman error.
- Private images are checked only with a login (see Private registries).
- Only well-known public registries are contacted. For your own registry: `CONTAINEREDITOR_REGISTRIES=harbor.example.com containereditor check`.
- Docker Hub limits anonymous requests.
- Editing `ARG`/`ENV` through forms or `set` can change comments and quoting inside that instruction.

## Security

Building runs the commands in the Dockerfile on your machine. Browser builds are off unless you start with `--allow-build`, need the token in the printed URL, and are limited to the workspace folder. Details: [SECURITY.md](SECURITY.md).

## Development

```bash
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

## License

[Apache-2.0](LICENSE) © 2026 beomzh. Docker and Podman are trademarks of their owners; this project is not affiliated with them.
