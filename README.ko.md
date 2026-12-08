# <img src="public/logo.svg" alt="" width="40" align="top"> Container Editor

[English](README.md) | 한국어 | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

**Dockerfile / Containerfile** 을 만들고 고치고, 검사하고, 결과 이미지를 미리 보고, 빌드합니다. 웹과 명령줄 모두 지원하며 외부 패키지는 `yaml` 하나만 씁니다. **Kubernetes YAML** 도 편집하고 Dockerfile 과 맞춰 검사합니다.

## 빠른 시작

Docker 만 설치되어 실행 중이면 됩니다. Linux, macOS, Windows 모두 명령이 같습니다.

### 1. 에디터 받기 (한 번만)

```bash
docker build -t containereditor https://github.com/beomzh/containereditor.git#main
```

1분 정도 걸립니다. 내려받거나 clone 할 것은 없습니다.

### 2. 실행하기

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 containereditor
```

이 터미널은 켜 두세요. `Ctrl+C` 를 누르면 종료됩니다.

### 3. 브라우저에서 열기

**http://localhost:4173/?lang=ko** 에 접속하면 예제 Dockerfile 이 들어 있습니다.

- **열기**로 내 Dockerfile 을 불러오거나 가운데에 직접 씁니다.
- **① 이미지 확인**은 `FROM` 이미지가 실제로 있는지 알려줍니다.
- 오른쪽에서 이미지가 어떻게 만들어지는지 봅니다.
- **저장**을 누르면 파일이 내려받아집니다.

### 안 될 때

| 보이는 메시지 | 해결 |
|---|---|
| `Cannot connect to the Docker daemon` | Docker 를 실행하세요. Linux 에서 `permission denied` 면 `sudo docker …` 로 실행 |
| `port is already allocated` / `address already in use` | 다른 포트 사용: `-p 127.0.0.1:8080:4173` 후 http://localhost:8080 접속 |
| 페이지가 안 열림 | 2번의 터미널이 계속 실행 중인지 확인 |

## 사용 방법

1. 위쪽에서 **Dockerfile** 또는 **Kubernetes** 를 고릅니다.
2. **새로 만들기**에서 템플릿을 고르거나, **열기**·끌어다 놓기로 내 파일을 불러옵니다.
3. 왼쪽 폼에서 값을 바꾸거나(항목 제목을 누르면 펼쳐집니다) 가운데에 직접 씁니다. 서로 바로 반영됩니다.
4. 편집기 아래의 검사 결과를 읽습니다. 항목을 누르면 해당 줄로 이동합니다.
5. **이미지 확인**을 누르면 이미지와 태그가 있는지 알려줍니다. 아직 묻는 중인 항목에는 도는 표시가 보입니다.
6. **저장**을 눌러 파일을 내려받습니다.

**"linux/amd64 용 이미지가 없습니다"** 는 이미지는 있지만 다른 플랫폼용만 있다는 뜻입니다. `mcr.microsoft.com/windows/nanoserver` 같은 Windows 이미지는 `windows/amd64` 여야 합니다. 메시지 아래의 **플랫폼 바꾸기** 버튼이나 위쪽 **플랫폼** 목록을 쓰세요.

에디터의 **도움말** 버튼에도 같은 설명이 있고, `containereditor help --lang ko` 는 모든 명령·옵션·환경 변수를 보여줍니다.

## 선택: 내 폴더의 파일로 작업하기

현재 폴더의 `Dockerfile` 검사:

```bash
docker run --rm -v "$PWD:/work" containereditor validate --lang ko
```

**에디터에서 빌드하기.** Linux:

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 \
  -v "$PWD:/work" --user "$(id -u):$(id -g)" \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  containereditor serve --allow-build --lang ko
```

Docker Desktop 을 쓰는 macOS·Windows (PowerShell 은 한 줄로 쓰고 `${PWD}` 사용):

```bash
docker run --rm --init -p 127.0.0.1:4173:4173 -v "$PWD:/work" -v /var/run/docker.sock:/var/run/docker.sock --group-add 0 containereditor serve --allow-build --lang ko
```

출력된 주소를 `#token=…` 까지 통째로 열고 **② 빌드** 탭을 씁니다. 결과물은 **로컬 이미지** 또는 **이미지 파일 (.tar)** 을 고르세요.

> **Docker 소켓은 호스트 전체를 제어할 수 있습니다.** 빌드할 때만 마운트하고 신뢰하는 파일만 빌드하세요. `-p` 의 `127.0.0.1:` 을 빼면 같은 네트워크의 다른 사람이 접속할 수 있습니다.

## Podman 으로 시작하기

같은 이미지를 Podman 으로도 씁니다. 접속 주소는 위와 같습니다.

```bash
podman build -t containereditor https://github.com/beomzh/containereditor.git#main
```

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 containereditor serve --lang ko
```

**현재 폴더의 파일 검사**(rootless). `:Z` 는 SELinux 용입니다. 홈 폴더가 아닌 프로젝트 폴더에서 실행하세요:

```bash
podman run --rm --userns=keep-id --user "$(id -u):$(id -g)" -v "$PWD:/work:Z" containereditor validate --lang ko
```

**IP 가 바뀌는 서버에서 계속 띄워 두기.** 비밀번호는 원하는 값으로 바꾸고, 출력된 주소의 `SERVER-IP` 를 바꿔 접속한 뒤 `admin` 으로 로그인합니다:

```bash
podman run -d --restart=always --init --name containereditor -p 4173:4173 \
  -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --lang ko
```

```bash
podman logs containereditor
```

재부팅 후에도 자동으로 시작하려면 `systemctl --user enable podman-restart` 와 `loginctl enable-linger "$USER"` 를 실행하세요. `firewalld` 를 쓰면 `sudo firewall-cmd --add-port=4173/tcp` 로 포트를 엽니다.

Podman 에서는 이 컨테이너 안에서 이미지 빌드를 할 수 없습니다. 빌드하려면 npm 으로 설치해 `containereditor build --engine podman` 을 쓰세요.

## Compose 로 실행하기

compose 파일은 **기본적으로 다른 컴퓨터에 엽니다**(포트 4173, 암호화 없는 HTTP). 시작하기 전에 `.env` 에 `CONTAINEREDITOR_PASSWORD` 를 지정하세요. 없으면 에디터가 시작하지 않습니다. 이 컴퓨터에서만 쓰려면 `EDITOR_BIND=127.0.0.1` 과 `EDITOR_SERVE_ARGS=" "` 를 지정합니다.

**업데이트 후에는 먼저 `down` 하세요.** `up -d --build` 만 하면 새 이미지는 만들어지지만 기존 컨테이너가 계속 돕니다. 위쪽 이름 옆의 버전(마우스를 올리면 시작 시각)으로 실제 실행 중인 것을 확인할 수 있습니다:

```bash
podman-compose -f podman-compose.yaml down
```

```bash
podman-compose -f podman-compose.yaml up -d --build
```

Docker 용과 Podman 용 compose 파일이 `deploy/compose/` 에 있습니다. 저장소를 받아 실행합니다:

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

`aardvark-dns ... Address already in use` 오류는 서버가 자체 DNS 서버를 돌리고 있다는 뜻입니다. Podman 파일은 기본 네트워크를 써서 이를 피합니다. 이전 파일로 이 오류를 봤다면 `down` 후 업데이트해 다시 실행하세요.

http://localhost:4173 을 엽니다. 접속 주소와 토큰은 로그에 있습니다 (Podman 은 `podman` 과 Podman 파일 사용):

```bash
docker compose -f docker-compose.yaml logs
```

설정은 `.env` 에 적습니다(파일 안에 줄마다 설명이 있습니다): 언어, 레지스트리, 다른 컴퓨터에서 접속, 토큰. 다른 컴퓨터에서 접속하려면 `CONTAINEREDITOR_PASSWORD` 를 지정합니다. 로그인 파일이나 사설 CA 는 `config/` 에 둡니다. 에디터는 사용자 1000 으로 실행되므로 읽을 수 있게 해 주세요:

```bash
sudo chown 1000 config/auth.json            # Docker on Linux, rootful Podman
podman unshare chown 1000 config/auth.json  # rootless Podman
```

중지는 `up -d --build` 대신 `down` 입니다. 웹에서 추가한 레지스트리는 `down -v` 를 하기 전까지 `registry-data` 볼륨에 남습니다.

## 서버의 파일

`--allow-files` 로 시작하면 **서버 파일** 버튼으로 서버의 한 폴더(`--workspace`, 컨테이너에서는 `/work`)에 있는 Dockerfile, YAML/JSON 파일을 열고 저장하고 내려받습니다. 그 위치에 폴더를 마운트하세요. 에디터는 사용자 1000 으로 실행되므로 먼저 폴더 권한을 줍니다:

```bash
mkdir -p work && sudo chown -R 1000:1000 work
```

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/work:/work:Z" containereditor serve --allow-any-ip --allow-files
```

compose 는 `deploy/compose/work`(또는 `EDITOR_WORK_DIR`)를 마운트합니다. `EDITOR_SERVE_ARGS` 에 `--allow-files` 를 추가하세요. 폴더 바로 아래의 파일만 보이고, 심볼릭 링크는 따라가지 않으며, 덮어쓸 때는 먼저 묻습니다. 상단의 **열기**·**저장**은 그대로 내 컴퓨터를 씁니다.

**패널:** 편집기 양옆의 막대를 끌어 좌우 패널 너비를 바꾸고, `‹` `›` 로 접고, 막대를 두 번 누르면 원래대로 돌아갑니다.

## 환경 변수

설정은 환경 변수로 합니다. 명령 앞에 두거나, 컨테이너는 **이미지 이름 앞에** `-e` 로 줍니다:

```bash
CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor serve
podman run --rm --init -p 127.0.0.1:4173:4173 -e CONTAINEREDITOR_REGISTRIES=registry.local:5000 containereditor
```

이미지 이름 뒤에 쓴 것은 환경 변수가 아니라 에디터의 인자가 됩니다. `containereditor serve set ENV X=Y` 처럼 쓰면 안내 메시지와 함께 거부합니다.

| 변수 | 의미 |
|---|---|
| `CONTAINEREDITOR_REGISTRIES` | 추가로 접속할 레지스트리 호스트, 쉼표 구분 (`host` 또는 `host:port`) |
| `CONTAINEREDITOR_AUTH_FILE` | `podman login --authfile` 로 만든 로그인 파일 |
| `CONTAINEREDITOR_REGISTRY_FILE` | 웹 에디터에서 추가한 레지스트리를 저장할 파일 |
| `CONTAINEREDITOR_ADMIN_TOKEN` | 레지스트리 관리자 토큰 고정 (16자 이상) |
| `CONTAINEREDITOR_USER` | 로그인 사용자 이름 (기본 `admin`) |
| `CONTAINEREDITOR_PASSWORD` | 로그인 비밀번호 8자 이상 (원격 접속 시 필수) |
| `NODE_EXTRA_CA_CERTS` | 사설 CA 의 PEM 파일 |
| `CONTAINEREDITOR_LANG` | 기본 언어: `en`, `ko`, `zh`, `ja` |
| `CONTAINEREDITOR_LOG_FILE` | 로그를 이 파일에도 기록 (기본은 끔) |
| `CONTAINEREDITOR_LOG_MAX_SIZE` | 이 크기가 되면 로그 파일 교체 (기본 10m) |
| `CONTAINEREDITOR_LOG_MAX_FILES` | 남길 이전 로그 파일 수 (기본 5) |

### 로그

에디터는 이미지 확인, 레지스트리 추가·제거(접속한 주소 포함), 거부된 관리자 토큰, 빌드, 오류를 기록합니다. 비밀번호와 토큰은 기록하지 않습니다. 파일을 지정하면 남으며, 크기에 따라 교체되고(`editor.log` → `editor.log.1` …) 소유자만 읽을 수 있습니다.

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_LOG_FILE=/data/logs/containereditor.log \
  containereditor serve --allow-any-ip
```

compose 는 이미 `/data/logs/containereditor.log` 에 기록하고(10 MB, 이전 파일 5개) 콘솔 로그 크기도 제한합니다. 읽는 방법:

```bash
podman exec containereditor tail -f /data/logs/containereditor.log
```

```bash
cd deploy/compose && podman-compose -f podman-compose.yaml exec containereditor tail -f /data/logs/containereditor.log
```

## Docker 없이 쓰기 (npm)

Node.js 22 이상이 필요합니다.

```bash
npm install -g github:beomzh/containereditor#v0.11.0
```

```bash
containereditor serve --lang ko
```

그다음 http://localhost:4173 을 엽니다. 다른 명령은 [명령줄](#명령줄)을 보세요.

## 다른 컴퓨터에서 접속하기

기본값으로는 실행한 컴퓨터에서만 열립니다.

**SSH 터널** (설정 변경 없음, 암호화됨). 내 컴퓨터에서 실행한 뒤 http://localhost:4173 을 엽니다:

```bash
ssh -N -L 4173:localhost:4173 user@server
```

**IP 가 바뀌는 서버(DHCP).** `--allow-any-ip` 는 어떤 IPv4 주소로 온 요청이든 받으므로 주소를 적지 않아도 됩니다. 출력된 주소의 `SERVER-IP` 를 서버의 현재 IP 로 바꿔 접속하세요:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-any-ip --lang ko
```

다른 컴퓨터에서는 로그인해야 합니다. `CONTAINEREDITOR_PASSWORD`(8자 이상)를 지정하세요. 사용자 이름은 `CONTAINEREDITOR_USER` 가 없으면 `admin` 입니다. 도메인 이름은 `--allow-host` 에 적지 않으면 거부합니다.

**네트워크에 열기.** `192.168.0.10` 는 브라우저에 입력할 서버의 주소나 이름으로 바꾸세요. Docker:

```bash
docker run --rm --init -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang ko
```

npm (`--allow-host` 가 있는 버전):

```bash
CONTAINEREDITOR_PASSWORD='change-this-password' containereditor serve --allow-host 192.168.0.10 --lang ko
```

- 출력되는 **다른 컴퓨터에서** 주소를 엽니다. 브라우저가 아이디와 비밀번호를 묻습니다.
- 비밀번호를 지정하면 서버 자신을 포함한 모든 요청에 필요합니다. 10번 틀리면 그 주소는 1분 기다려야 합니다.
- 빌드는 서버 자신에서만 됩니다. Docker 에서는 원격 빌드가 꺼진 것과 같습니다. `--allow-remote-build`(`--allow-build` 와 함께)로 허용할 수 있지만, 주소를 아는 사람이 명령을 실행할 수 있게 됩니다.
- `-p 8080:4173` 처럼 바꿨다면 출력된 주소의 포트를 8080 으로 바꿔 접속하세요.
- **통신은 암호화되지 않은 HTTP 입니다.** 믿을 수 있는 네트워크에서만 쓰거나 앞에 HTTPS 리버스 프록시를 두세요.

## 사설 레지스트리

### 실행 중에 레지스트리 추가·제거

`--allow-registry-admin` 으로 시작해 두면 재시작할 필요가 없습니다:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang ko
```

```bash
podman logs containereditor
```

1. 웹 에디터에서 **레지스트리** 버튼을 누릅니다.
2. 로그에 나온 **레지스트리 관리자 토큰**을 입력합니다.
3. 호스트(예: `registry.example.com:5000`)를 넣고, 비공개 이미지면 사용자 이름과 비밀번호도 넣은 뒤 **검증 후 추가**를 누릅니다. 서버가 먼저 접속하고 로그인해 본 뒤 성공한 것만 저장합니다.
4. 제거는 같은 화면의 **삭제**입니다.

- 목록의 각 레지스트리에 통신 여부가 표시됩니다: 이름이 조회된 주소(DNS), 응답, 로그인. 이름을 못 찾으면 사용 중인 DNS 서버가 함께 보입니다.
- 관리자 토큰을 가진 사람은 서버가 아무 호스트에나 접속하게 하고 로그인을 저장할 수 있습니다. 비밀번호처럼 다루세요.
- HTTP 이므로 다른 컴퓨터에서 입력한 비밀번호는 암호화되지 않습니다. SSH 터널이나 HTTPS, 읽기 전용 계정을 권합니다.
- 레지스트리 파일의 비밀번호는 base64 인코딩일 뿐 암호화가 아닙니다 (소유자만 읽기).
- `CONTAINEREDITOR_ADMIN_TOKEN` 을 지정하지 않으면 시작할 때마다 새 관리자 토큰이 출력됩니다.

### 사설 인증서를 쓰는 레지스트리

"인증서를 신뢰할 수 없습니다"가 나오면 시작할 때 CA 인증서(PEM)를 지정해야 합니다. 실행 중에는 추가할 수 없습니다. 그 레지스트리에서 이미 pull 하는 서버라면 보통 `/etc/containers/certs.d/<host:port>/` 에 있습니다. `ca.pem` 으로 복사하세요:

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  -v "$PWD/ca.pem:/run/ca.pem:ro,Z" -e NODE_EXTRA_CA_CERTS=/run/ca.pem \
  -v containereditor-data:/data -e CONTAINEREDITOR_REGISTRY_FILE=/data/registries.json \
  containereditor serve --allow-any-ip --allow-registry-admin --lang ko
```

### 시작할 때 지정하기

공개 이미지는 로그인 없이 pull 할 수 있습니다. **비공개 저장소만** 로그인이 필요합니다(여기서 확인할 때와 클러스터가 pull 할 때 모두).

"이미지 확인"이 사설 이미지를 읽게 하려면 로그인 파일을 만듭니다(읽기 전용 계정 권장):

```bash
podman login --authfile ./auth.json harbor.example.com
```

그 파일을 명령줄이나 서버에 알려줍니다:

```bash
CONTAINEREDITOR_AUTH_FILE=./auth.json containereditor check Dockerfile
```

에디터를 컨테이너로 쓸 때(rootless Podman, Docker 는 `--userns` 대신 `--user "$(id -u)"`):

```bash
podman run --rm --init -p 127.0.0.1:4173:4173 --userns=keep-id:uid=1000,gid=1000 \
  -v "$PWD/auth.json:/run/auth.json:ro,Z" -e CONTAINEREDITOR_AUTH_FILE=/run/auth.json containereditor
```

Kubernetes 에서는 파일을 Secret 으로 만들고 Deployment 에 다음 부분을 추가합니다:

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

- 파일에 있는 레지스트리에만 HTTPS 로 로그인 정보를 씁니다. 사설 CA 는 `NODE_EXTRA_CA_CERTS=/path/ca.pem` 으로 지정합니다.
- Docker Desktop 은 비밀번호를 시스템 키체인에 보관해 읽을 수 없습니다. `podman login --authfile` 이나 비밀번호가 담긴 `auth.json` 을 쓰세요. 필요 없으면 파일을 지우고, 절대 커밋하지 마세요.
- 확인에 성공하면 에디터가 이미지를 읽을 수 있다는 뜻입니다. 클러스터 노드가 pull 할 수 있는지는 노드의 네트워크와 `imagePullSecrets` 에 달려 있습니다.

## Kubernetes 에서 실행하기

매니페스트는 [`deploy/kubernetes/`](deploy/kubernetes) 에 있습니다. 서버는 클러스터에서 돌고, 내 컴퓨터에서 접속합니다. `registry.example.com` 은 사용하는 레지스트리로 바꾸세요.

### 1. 이미지를 레지스트리에 올리기

```bash
podman build -t registry.example.com/containereditor:v0.11.0 https://github.com/beomzh/containereditor.git#v0.11.0
```

```bash
podman login registry.example.com
```

```bash
podman push registry.example.com/containereditor:v0.11.0
```

사설 레지스트리라면 pull Secret 을 만들고 매니페스트의 `imagePullSecrets` 주석을 풉니다:

```bash
kubectl create secret docker-registry regcred --docker-server=registry.example.com --docker-username=USER --docker-password=PASSWORD
```

### 2. 접속 방법 고르기

| 내 상황 | 매니페스트 | 브라우저 주소 | 로그인 |
|---|---|---|---|
| 내 컴퓨터에 `kubectl` 이 있음 | `port-forward.yaml` | `http://localhost:4173` | 필요 없음 |
| 서버에만 `kubectl` 이 있음 | `port-forward.yaml` + SSH | `http://localhost:4173` | 필요 없음 |
| 브라우저만, 도메인 없음 | `nodeport.yaml` | `http://노드IP:30417/` | 필요 |
| 브라우저만, 도메인 있음 | `ingress.yaml` | `https://editor.example.com/` | 필요 |

### 3. 로그인 계정 (nodeport, ingress)

매니페스트를 적용하기 **전에** 아이디와 비밀번호를 만듭니다:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/create-login.sh
```

```bash
sh create-login.sh
```

스크립트가 Secret 을 만들고 계정을 출력합니다(`-n 네임스페이스`, 다시 보기 `--show`, 새 비밀번호와 재시작 `--rotate`). `LOGIN_USER`, `LOGIN_PASSWORD` 를 주지 않으면 아이디는 `admin`, 비밀번호는 임의 값입니다. POSIX 셸(Linux, macOS, WSL, Git Bash)이 필요합니다. 스크립트 없이 하려면:

```bash
kubectl create secret generic containereditor-login --from-literal=username=admin --from-literal=password='change-this-password'
```

Secret 을 볼 수 있는 사람을 제한하세요. 주소를 열면 브라우저가 로그인을 묻습니다.

### 4. 적용하고 접속하기

고른 매니페스트(예: `nodeport.yaml`)를 받아 이미지(와 도메인)를 고친 뒤 적용합니다:

```bash
curl -fsSLO https://raw.githubusercontent.com/beomzh/containereditor/main/deploy/kubernetes/nodeport.yaml
```

```bash
kubectl apply -f nodeport.yaml
```

**A. 내 컴퓨터에 `kubectl` 이 있음**

```bash
kubectl port-forward service/containereditor 4173:4173
```

`http://localhost:4173` 을 엽니다. 명령은 켜 둔 채로 두세요.

**B. 서버에만 `kubectl` 이 있음**

서버에서:

```bash
kubectl port-forward service/containereditor 4173:4173
```

내 컴퓨터의 다른 터미널에서:

```bash
ssh -N -L 4173:127.0.0.1:4173 user@SERVER
```

그다음 내 컴퓨터에서 `http://localhost:4173` 을 엽니다. `port-forward --address 0.0.0.0` 은 토큰 없이 노출되므로 쓰지 마세요.

**C. 브라우저만, 도메인 없음**

```bash
kubectl get nodes -o wide
```

내 컴퓨터에서 닿는 `INTERNAL-IP`(또는 `EXTERNAL-IP`)와 포트 `30417` 을 씁니다. 방화벽에서 이 포트를 허용해야 합니다.

**D. 브라우저만, 도메인 있음**

`ingress.yaml` 의 `editor.example.com` 을 바꾸고, 거기 적힌 TLS Secret 을 만들고, DNS 를 ingress controller 로 향하게 합니다. OpenShift 는 Ingress 부분과 `runAsUser` 줄을 지우고, `--allow-host` 에 같은 이름을 적은 뒤 Route 를 만듭니다:

```bash
oc create route edge containereditor --service=containereditor --port=http --hostname=editor.apps.example.com
```

### 5. 안 될 때

| 증상 | 확인할 것 |
|---|---|
| `401` | 아이디·비밀번호가 없거나 틀림. |
| `429` | 비밀번호를 너무 많이 틀림. 1분 기다리세요. |
| `403 forbidden host` | 주소의 이름이 `--allow-host` 의 값과 다름. |
| `ImagePullBackOff` | 이미지 이름, 노드에서 레지스트리 접속, `imagePullSecrets` (`kubectl describe pod -l app.kubernetes.io/name=containereditor`) |
| 연결 시간 초과 | 방화벽, 노드 IP, `kubectl get pod,svc` |

Kubernetes 안에서는 이미지 빌드를 할 수 없습니다(Docker 소켓이 없음). 편집과 검사는 됩니다.

## Helm 차트 작성

**Helm** 탭은 차트의 파일(`Chart.yaml`, `values.yaml`, 템플릿)을 편집하는 화면입니다. 새 차트(Deployment 와 Service)로 시작하거나 **Kubernetes YAML 에서 가져오기**로 Kubernetes 화면의 YAML 을 가져오고, **파일 추가**나 끌어다 놓기로 파일을 더하고, 차트를 `.tgz` 로 내려받습니다.

이미 있는 차트도 열 수 있습니다: **차트 열기 (.tgz)**, **폴더 열기**, 또는 화면에 끌어다 놓기. 텍스트 파일은 경로 그대로 들어오고, 압축된 하위 차트(`charts/*.tgz`)는 폴더로 풀어 가져오고, 바이너리와 256 KB 가 넘는 파일은 가져오지 못한 목록으로 표시되며 내려받는 차트에는 없습니다 (최대 200개).

에디터는 Helm 없이 할 수 있는 검사를 합니다: YAML 과 `Chart.yaml` 항목, 닫히지 않은 `{{ }}`, 빠진 `end`, 정의되지 않은 템플릿, `values.yaml` 에 없는 `.Values` 항목. 실제 결과는 서버를 `--allow-helm` 으로 시작하면 **검사**와 **렌더링**이 `helm lint` 와 `helm template` 을 실행해(이미지에 Helm 이 들어 있습니다) 보여 주고, 문제는 파일과 줄에 연결됩니다.

```bash
podman run -d --init --name containereditor -p 4173:4173 -e CONTAINEREDITOR_PASSWORD='change-this-password' \
  containereditor serve --allow-any-ip --allow-helm
```

`--allow-helm` 이면 서버가 보낸 파일로 Helm 을 실행합니다. 차트 파일(차트 안의 평범한 이름의 텍스트 파일)만 받고 최대 1 MB, 임시 폴더에서, 클러스터 없이, 한 번에 하나씩 실행합니다. Compose 에서는 `EDITOR_SERVE_ARGS` 에 `--allow-helm` 을 추가하세요.

## 웹 에디터

| 영역 | 기능 |
|---|---|
| 편집기 | 문법 색상, 문제 줄 표시, 메시지를 누르면 해당 줄로 이동 |
| 스테이지·설정 (왼쪽) | `FROM` 변경, `ARG` `ENV` `LABEL` `USER` `WORKDIR` `EXPOSE` `CMD` `ENTRYPOINT` 추가·수정·삭제, 스테이지 추가·삭제·분리·내보내기 |
| 결과 미리보기 | 스테이지 흐름, 실행 프로세스, 사용자, 환경 변수, 포트, 복사 파일, 레이어, `--build-arg` 시험 |
| 호환성 | 베이스 이미지가 linux/amd64, linux/arm64, windows/amd64, windows/arm64 에 있는지 |
| 빌드 | 실제 빌드. 결과 위치를 전후로 표시 |

언어: 영어(기본), 한국어, 중국어, 일본어.

## S2I 이미지로 빌드하기

S2I(Source-to-Image) 이미지는 그 언어를 빌드하는 방법을 이미 알고 있습니다. **새로 만들기…**에서 **S2I** 를 고르거나 `containereditor new s2i` 를 실행합니다:

```dockerfile
FROM registry.access.redhat.com/ubi9/nodejs-22:1
COPY --chown=1001:0 . /tmp/src
RUN /usr/libexec/s2i/assemble
EXPOSE 8080
USER 1001
CMD ["/usr/libexec/s2i/run"]
```

1. `COPY` 가 내 폴더를 **`/tmp/src`** 에 넣습니다. `assemble` 은 **여기를 읽습니다.**
2. `assemble` 이 그 내용을 앱 폴더로 옮기거나 빌드합니다.
3. 컨테이너가 시작되면 `run` 이 앱을 실행합니다.

| 이미지 (UBI 9) | 스크립트 위치, 사용자 | `assemble` 이 `/tmp/src` 에서 읽는 것 | 결과 위치 | `run` 이 실행하는 것 |
|---|---|---|---|---|
| `nodejs-22`, `nodejs-24` | `/usr/libexec/s2i`, 1001 | `package.json`: `npm install`, `npm run build` 가 있으면 실행, 이후 개발 의존성 제거 | `/opt/app-root/src` | `npm run start` |
| `python-312` | `/usr/libexec/s2i`, 1001 | `requirements.txt`, `setup.py`, `pyproject.toml`: `pip install` | `/opt/app-root/src` | `app.sh`, 없으면 `app.py` |
| `openjdk-17`, `openjdk-21` | `/usr/local/s2i`, 185 | `pom.xml`: Maven 빌드 | `/deployments` | `/deployments` 의 jar |

- `FROM` 을 바꾸면 스크립트 위치와 사용자도 표에 맞게 바꿉니다.
- 설정은 `RUN .../assemble` **앞에** `ENV` 로 적습니다. 예: `ENV NPM_BUILD=compile`(빌드 스크립트 이름), `NPM_RUN=dev`(시작할 스크립트), `APP_FILE=main.py`.
- 폴더 전체가 복사됩니다. `.dockerignore` 에 `node_modules`, `.git`, 비밀 파일을 적어 두세요.

다른 이미지는 규칙이 다릅니다. 스크립트가 하는 일은 직접 읽어 확인할 수 있습니다(`podman` 도 같습니다):

```bash
docker run --rm registry.access.redhat.com/ubi9/nodejs-22:1 cat /usr/libexec/s2i/assemble
```

## 점검 도구 이미지

`FROM` 과 컨테이너 `image` 칸에서 추천합니다:

| 이미지 | 들어 있는 도구 |
|---|---|
| `registry.k8s.io/kubectl:v1.37.3` | kubectl |
| `alpine/k8s:1.37.3` | kubectl, curl, nc, ping |
| `nicolaka/netshoot:v0.17` | curl, telnet, ss, nc, dig, ping |
| `curlimages/curl:8.23.0` | curl, nc, ping |
| `busybox:1.37` | telnet, nc, ping |
| `registry.access.redhat.com/ubi9/ubi:latest` | curl, ss |

`registry.k8s.io/kubectl` 에는 셸이 없습니다. kubectl 버전은 클러스터와 마이너 버전 1 이내로 맞추세요.

클러스터 안에서 네트워크를 확인할 임시 파드:

```bash
kubectl run net --rm -it --image=nicolaka/netshoot:v0.17 --restart=Never -- bash
```

## 입력 중 추천(자동완성)

옵션을 외울 필요가 없습니다. 두 편집기 모두 입력하는 동안 후보를 설명과 함께 보여줍니다.

| 키 | 동작 |
|---|---|
| `↑` `↓` 후 `Enter` 또는 `Tab` | 선택해서 넣기 |
| `Esc` | 닫기 |
| `Ctrl+Space`, `Alt+/` (macOS 는 `Option+/`), **추천** 버튼 | 추천 열기 |

- Dockerfile: 지시어, 옵션, 이미지와 실제 태그, 스테이지 이름, 변수, 사용자, 포트
- Kubernetes: 현재 위치에 맞는 키, 허용 값, 파일 안의 ConfigMap·Secret·Service 이름, Dockerfile 의 포트
- 자유롭게 쓰는 값(이미지, 포트, 경로)에서는 화살표로 고르지 않으면 `Enter` 가 입력한 값을 그대로 둡니다.

## 편집 단축키

흔히 쓰는 코드 편집기처럼 동작합니다. **F1** 이나 **⌨ 단축키** 버튼을 누르면 Windows/Linux·macOS 키가 모두 나옵니다.

- `"` `'` `` ` `` `(` `[` `{` 를 치면 짝이 함께 생기고, 글자를 선택하고 치면 감쌉니다.
- `Tab` / `Shift+Tab` 으로 들여쓰기, 편집기에서 빠져나갈 때는 `Esc` 후 `Tab`.
- `Ctrl/Cmd+/` 주석, `Alt/Option+↑↓` 줄 이동(`Shift` 를 더하면 복제).
- `RUN dnf install -y tel` 을 치면 `telnet` 을 추천합니다. 패키지 이름은 배포판(`apt`, `dnf`, `apk`, `pip`, `npm`)에 맞춥니다.
- 옆 폼에 입력한 값은 바로 반영됩니다.
- 테마는 상단에서 밝게·어둡게·시스템 중에 고릅니다.
- 옆 패널의 항목은 처음에는 접혀 있고(**이 파일의 객체** 제외) ▾ 로 펼칩니다. 위쪽에 **모두 펼치기 / 모두 접기** 가 있습니다.

## Kubernetes YAML

웹 에디터 위쪽의 **Kubernetes** 를 누릅니다. 왼쪽 폼을 채우면 가운데 YAML 이 바뀌고, 주석은 유지됩니다.

- 지원 종류: Deployment, StatefulSet, DaemonSet, Job, CronJob, Service, ConfigMap, Secret, Ingress, Route (OpenShift), PersistentVolumeClaim, PersistentVolume, ServiceAccount, Role, ClusterRole, RoleBinding, ClusterRoleBinding, Namespace, HorizontalPodAutoscaler, NetworkPolicy, PodDisruptionBudget, ResourceQuota, LimitRange
- **확장·통신·제한:** HPA, PDB, NetworkPolicy 를 추가하면 파일에 있는 워크로드에 맞춰 연결됩니다. 통신 규칙은 방향, 상대(파드·네임스페이스·IP 대역·DNS), 포트를 골라 추가합니다. CPU 요청 누락, 노드 drain 을 막는 PDB, DNS 없는 나가는 통신 제한, 순서가 틀린 LimitRange 값을 알려줍니다.
- **GPU:** 컨테이너 설정에서 `nvidia.com/gpu`, `amd.com/gpu`, Intel 을 고르면 `limits` 에 적힙니다. 노드 선택(nodeSelector)과 toleration 은 별도 항목입니다.
- **권한(RBAC):** ServiceAccount 의 **이 계정에 권한 주기**에서 자원과 동작을 체크하면 Role(또는 ClusterRole)과 연결(Binding)이 함께 만들어집니다. **관리자·개발자·뷰어**를 고르면 기본 제공 `admin`·`edit`·`view` ClusterRole 에 연결(Binding)만 추가합니다. Role 에서는 동작을 체크박스로 고치고, `apiGroups` 는 체크한 자원에 맞춰집니다. 자원은 묶음(앱·파드, 네트워크, 설정·비밀값, 저장소, 계정·권한)별로 또는 전체를 한 번에 체크합니다. `*`, `cluster-admin`, Secret 접근은 알려줍니다.
- 자주 하는 실수 검사: 아무것도 못 고르는 selector, 리소스 제한 없음, 태그 없는 이미지, 없는 오브젝트 참조
- **Dockerfile 연계:** `containerPort` 와 `EXPOSE`, `runAsNonRoot` 와 `USER`, `command`/`args` 가 덮는 대상
- Secret 값은 가려서 보여주고 브라우저에 저장하지 않습니다.
- **오브젝트 골라 작업:** 체크박스로 고르면 편집기와 검사 목록에 체크한 것만 보이고, 수정은 전체 파일에 반영됩니다. **선택한 것 저장**은 고른 것만 저장합니다. **선택 삭제·모두 삭제**는 먼저 확인하며 되돌리기로 복구할 수 있습니다. 고른 것에: 네임스페이스 지정, 라벨 값 일괄 변경(라벨·selector·파드 템플릿), 라벨 일괄 추가. 오브젝트 이름을 바꾸면 참조도 함께 바뀝니다.
- 연결 목록이 Deployment ↔ Service ↔ Ingress/Route 를 표시합니다: `✓` 정상, `!` 불일치, `?` 파일에 없음.
- **Helm 차트:** 오른쪽의 **Helm 차트** 카드(또는 아래 명령)가 YAML 을 같은 오브젝트로 렌더링되는 차트로 만듭니다. 이미지, replicas, 리소스, 호스트, 용량, Secret 값은 `values.yaml` 로 빠지며, Secret 값은 복사하지 않아 설치할 때 물어봅니다. 네임스페이스는 `helm install -n` 에 맡기고 `Namespace` 오브젝트는 차트에 넣지 않습니다.
- **값 고르기.** "values.yaml 로 뺄 값"에서 설치할 때 바꿀 수 있어야 하는 것을 체크합니다. 권장 항목(이미지, replicas, 리소스, 호스트, 용량, Service 유형)이나 어떤 오브젝트의 일반 값이든(이름·값으로 거르기) 고를 수 있고, 나머지는 템플릿에 남습니다. 명령줄에서는 `--values recommended|all|none`, `--param Deployment/web:spec.template.spec.containers.0.env.0.value`(여러 번 가능), 모든 선택지를 보는 `--list` 를 씁니다. Secret 값은 항상 설치할 때 받습니다.
- **Chart.yaml 과 values.yaml.** `Chart.yaml` 에는 차트 정보(이름, 버전, `appVersion`, 설명)가 들어갑니다(카드에서, 또는 `--chart-name`, `--chart-version`, `--app-version`, `--description` 으로 지정). `values.yaml` 에는 설치할 때 바꿀 값이 들어갑니다. 이미지 태그는 `appVersion` 을 따르게 할 수 있고(카드의 체크박스, 또는 `--tag-from-app-version`), 그러면 `values.yaml` 의 태그는 비워 두고 차트가 `appVersion` 을 씁니다. 카드는 차트에 들어가는 모든 파일과 그 용도를 보여 주고, 누른 파일의 내용을 보여 줍니다.

```bash
containereditor k8s new Deployment
```

```bash
containereditor k8s helm k8s.yaml --chart-name shop --chart-version 1.0.0 --out shop-1.0.0.tgz
```

명령은 폴더(`--out shop`)로도 쓸 수 있고, 비어 있지 않은 폴더는 `--force` 없이는 덮어쓰지 않습니다. 설치: `helm install shop ./shop-1.0.0.tgz --set dbSecret.password=…`.

```bash
containereditor k8s validate k8s.yaml --dockerfile Dockerfile
```

자주 하는 실수를 찾는 검사이며 클러스터의 전체 스키마 검증이 아닙니다. 클러스터에는 접속하지 않습니다.

## 명령줄

| 명령 | 설명 |
|---|---|
| `validate [파일]` | 문법과 모범 사례 검사 (`--strict`, `--json`) |
| `check [파일]` | `FROM` 이미지 존재 확인과 플랫폼 표. `--platform` 으로 지정한 플랫폼이 안 되면 실패 |
| `preview [파일]` | 스테이지와 결과 이미지 (`--online` 은 베이스 설정까지 읽음) |
| `new [템플릿]` | `node`, `go`, `python`, `java`, `gradle`, `rust`, `s2i`, `windows`, `blank` |
| `add` / `set` / `remove` / `from` | 지시어 편집. 예: `set Dockerfile ENV NODE_ENV=production` |
| `stage add\|remove\|rename\|split\|extract` | 스테이지 작업 |
| `build [파일]` | Docker/Podman 빌드 (`--dry-run` 은 명령만 표시) |
| `k8s helm [파일]` | Kubernetes YAML 로 Helm 차트 만들기 (`--chart-name`, `--chart-version`, `--out 폴더\|파일.tgz`) |
| `serve` | 웹 에디터 시작 (`--allow-registry-admin`: 실행 중 레지스트리 관리) |

파일을 생략하면 `Dockerfile`, 없으면 `Containerfile` 입니다. 전체 옵션은 `containereditor --help --lang ko`. 종료 코드: `0` 정상, `1` 문제 발견, `2` 사용 오류, `3` 빌드 실패.

## 빌드 결과가 만들어지는 위치

| `--output` | 결과물 | 위치 |
|---|---|---|
| `image` (기본) | `--tag` 이름의 이미지 | 엔진의 로컬 이미지 저장소. Docker Desktop·Podman machine 은 가상 머신 안 |
| `archive` | `docker load` 용 `.tar` | `--dest` 로 지정한 파일 |
| `folder` | 최종 스테이지의 파일들 | `--dest` 로 지정한 폴더 |

위치는 빌드 **시작 전에** 표시합니다. 기존 파일과 비어 있지 않은 폴더는 덮어쓰지 않습니다(CLI 는 `--force`). 원본 Dockerfile 은 바뀌지 않습니다.

## 지원 플랫폼

| 호스트 | 도구·테스트 | CI 실제 빌드 |
|---|---|---|
| Linux amd64 / arm64 | 지원 | 확인 |
| Windows amd64 | 지원 | 확인 (Windows 컨테이너: 이미지, tar) |
| Windows arm64 | 지원 | 미확인 (CI 러너에 Docker 없음) |

- Linux 이미지는 Linux 엔진, Windows 이미지는 Windows Docker 데몬이 필요합니다.
- Windows 데몬은 폴더 추출을 지원하지 않습니다.
- 다른 CPU 아키텍처 빌드에는 QEMU 에뮬레이션이 필요합니다.
- Podman 은 CI 에서 Linux rootless(amd64, arm64)로 시험합니다.

## 한계

- 미리보기는 빌드 없이 파일을 해석합니다. `RUN` 이 만드는 파일·사용자는 보이지 않습니다.
- 자체 검사 규칙이라 Docker/Podman 의 모든 오류를 잡지는 못합니다.
- 비공개 이미지는 로그인이 있어야 확인합니다 (사설 레지스트리 참고).
- 알려진 공개 레지스트리에만 접속합니다. 자체 레지스트리: `CONTAINEREDITOR_REGISTRIES=harbor.example.com containereditor check`
- Docker Hub 는 익명 요청에 한도가 있습니다.
- 폼이나 `set` 으로 `ARG`/`ENV` 를 고치면 해당 지시어의 주석·따옴표 모양이 바뀔 수 있습니다.

## 보안

빌드는 Dockerfile 의 명령을 내 컴퓨터에서 실행합니다. 브라우저 빌드는 `--allow-build` 로 켜야 하며, 출력된 주소의 토큰이 필요하고, 작업 폴더 안으로 제한됩니다. 자세한 내용: [SECURITY.ko.md](SECURITY.ko.md).

## 라이선스

[Apache-2.0](LICENSE) © 2026 beomzh
