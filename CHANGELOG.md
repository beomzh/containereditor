# Changelog

All notable changes are documented here. Format: [Keep a Changelog](https://keepachangelog.com), versioning: [SemVer](https://semver.org).

## [Unreleased]

### Fixed
- Opening the Helm page on a server without `--allow-helm` no longer leaves a 403 error in the browser console; asking whether Helm is on now answers "off".

### Security
- With `--allow-helm`, a `values.schema.json` could make Helm read files of the server and call any address through `$ref`; references outside the file are now refused.
- A Helm run that took longer than 20 seconds was not always stopped; it is now killed.

### Added
- **Helm page** (`/helm.html`): edit `Chart.yaml`, `values.yaml` and the templates of a chart in the editor, with checks for `{{ }}` blocks, undefined templates and `.Values` entries that are missing. With `serve --allow-helm` the server runs `helm lint` and `helm template` (the image now includes Helm, about 75 MB) and ties what Helm says to the file and line. A chart can start from the Kubernetes page and be downloaded as `.tgz`. Files are not limited to `templates/`: `crds/`, `charts/`, `values.schema.json`, `.helmignore`, `README.md` and `LICENSE` are allowed too, and an example list (Deployment, Ingress, `_helpers.tpl`, a CRD, a schema, …) adds ready-made files. Render includes the CRDs. DaemonSet and StatefulSet examples were added, and the editor suggests `.Values` keys from `values.yaml`, `.Chart`/`.Release` fields, functions, defined template names, Chart.yaml fields and Kubernetes fields in templates. A `.Values` entry a template uses but `values.yaml` lacks can be added to `values.yaml` with one click (or all at once, comments kept), Ctrl/⌘+click (or F12) on a `.Values.name` or an `include` name goes to where it is defined, and the Render output is no longer cut at a small height. `values.yaml` now suggests the keys the templates use (nested, without the ones already there) and the usual chart values, `Chart.yaml` suggests values such as an `icon` URL, templates no longer get odd Kubernetes suggestions around `{{ }}`, and a finding with its add button stays on one line. Deployment, StatefulSet, DaemonSet, Service, Ingress and ConfigMap examples now ask for a name and get their own file and their own entry in `values.yaml`, so several workloads in one chart no longer share values. Completion now also starts on an empty `{{ }}` and after `|`, knows what `.` and `$variables` hold inside `with` and `range`, offers many more template functions with how they are called, and Enter after `{{ if }}`, `range`, `with`, `define` or `block` adds the `{{- end }}`. The page says that namespace and release name are for the preview only and shows the matching `helm install` command.
- **Helm chart generator:** the "Helm chart" card on the Kubernetes page and `containereditor k8s helm` turn the YAML into a chart that renders to the same objects. Images, replicas, resources, hosts, sizes and Secret values go to `values.yaml` (Secret values are never copied). You choose which values go there: the recommended ones, or any plain value of any object (`--values`, `--param`, `--list` on the command line). The facts of the chart (name, version, appVersion, description) go to Chart.yaml, and the image tag can follow appVersion; the card lists every file of the chart with what it is for.

### Added
- The version of the running editor is shown next to its name (the start time as a tooltip) and served at `/api/version`.

### Fixed
- The header looks the same in every language, also in a narrow window.

## [0.9.0] - 2026-12-01

Compared with 0.8.0: server files, resizable panels, a new look and Compose fixes. Impact: **check your Compose setup**: it now opens to other computers by default

### Security
- **The Compose files now open the editor to other computers by default** (`0.0.0.0`, `--allow-any-ip`). A password is still required; set `EDITOR_BIND=127.0.0.1` and `EDITOR_SERVE_ARGS=" "` for this machine only.

### Added
- **Server files** (`serve --allow-files`): open, save and download Dockerfile and YAML/JSON files of the workspace folder; the image has a `/work` folder and the Compose files mount `work/`.
- **Resizable side panels** that can be folded; sizes are remembered.

### Changed
- A logo and a new look for the web editor, in light and dark.

### Fixed
- Compose: several options in `EDITOR_SERVE_ARGS` no longer reach the editor as one unknown option (`CONTAINEREDITOR_SERVE_ARGS`).
- `podman-compose` no longer fails with `aardvark-dns ... Address already in use` on hosts that run a DNS server: the Podman file uses the default network.

## [0.8.0] - 2026-12-01

Compared with 0.7.0: password sign-in instead of the access token, registries added while running, a log file, five more Kubernetes kinds, Compose files and clearer image checks. Impact: **action needed for remote access** (set `CONTAINEREDITOR_PASSWORD`)

### Breaking
- **Remote access uses a user name and password** (HTTP Basic, `CONTAINEREDITOR_USER` / `CONTAINEREDITOR_PASSWORD`) instead of the access token. `?access=` links and `CONTAINEREDITOR_ACCESS_TOKEN` no longer work; remote access will not start without a password. Kubernetes uses `create-login.sh` and the `containereditor-login` Secret.

### Security
- **Registry admin** (`serve --allow-registry-admin`, off by default): add and remove registries and logins in the web editor with a separate admin token. Anyone with that token can make the server contact any host; over plain HTTP the typed password is not encrypted.

### Added
- **Log file** (`CONTAINEREDITOR_LOG_FILE`) rotated by size, one line per event; on by default in the Compose files, which also limit the console log.
- **Connection status** for every listed registry: the address the name resolves to (DNS), the registry's answer and the login.
- **Registries window:** the server connects and logs in before saving; `CONTAINEREDITOR_REGISTRY_FILE` keeps entries across restarts (base64, mode 600).
- **Kubernetes:** HorizontalPodAutoscaler, NetworkPolicy, PodDisruptionBudget, ResourceQuota, LimitRange, with forms, checks and suggestions.
- **Compose files** for Docker and Podman in `deploy/compose/`.
- **Help** window in the web editor, `containereditor help` with environment variables and examples, and usage guides in the READMEs.

### Changed
- **Image checks** show a spinner and progress, and fill in results as they arrive.
- An image that exists only for other platforms lists them and offers to switch.
- An untrusted registry certificate is reported as such, with how to give the CA.
- A registry name that is not found (`ENOTFOUND`) says to check the spelling first, then name resolution.

### Fixed
- `serve` refuses unknown arguments (such as `set ENV X=Y`) instead of silently ignoring them.

## [0.7.0] - 2026-12-01

Compared with 0.6.0: private image checks with a login, Kubernetes manifests with a connection guide, and a token script. Impact: optional

### Security
- **Opt-in registry logins** (`CONTAINEREDITOR_AUTH_FILE`): credentials stay on the server and go only to their registry. Anyone who can use the editor can then look up images that account can read.

### Added
- **Private image checks** with the login from a `podman login --authfile` file, including tag suggestions.
- **`deploy/kubernetes/create-token.sh`** creates, shows and replaces the access token Secret.
- **Kubernetes manifests** in `deploy/kubernetes/` (port-forward, NodePort, Ingress) and a guide in four languages: how another computer connects, the access token, private registries and common errors.

## [0.6.0] - 2026-11-30

Compared with 0.5.0: permissions (RBAC), DaemonSet, GPU, deleting objects and tool images. Impact: optional

### Added
- **Tool images** in the suggestions: kubectl, netshoot (curl, telnet, ss), curl, busybox and UBI.
- **Delete selected** and **Delete all** objects, after a confirmation; Undo restores them.
- **DaemonSet** objects.
- **GPU resources** for containers (`nvidia.com/gpu`, `amd.com/gpu`, Intel), with the rules for extended resources checked.
- **Node selector and tolerations** for workloads.
- **RBAC**: Role, ClusterRole, RoleBinding and ClusterRoleBinding, with permissions as checkboxes, one step to give a ServiceAccount permissions (ticked by hand, or administrator, developer or viewer with the built-in roles), and warnings for risky grants. A new binding takes the ServiceAccount and role already in the file. Resources are ticked by group or all at once. Permissions already there are not added again, and repeated rules or bindings are reported.

## [0.5.0] - 2026-11-30

Compared with 0.4.0: Gradle, Rust and S2I templates, S2I builder images with a guide, and two fixes. Impact: optional

### Added
- **Java (Gradle) template** in the web editor and `new gradle`, with the Gradle version as `ARG GRADLE_VERSION`.
- **Rust and S2I templates** (`new rust`, `new s2i`).
- **S2I builder images** (Red Hat UBI 9) among the `FROM` suggestions.
- **How S2I works** in the README (what `assemble` reads and where the result goes) and in the S2I template's comments.

### Fixed
- **Java (Maven) template**: the jar is now named `app.jar`, which the container starts; before, it failed unless the project already used that name.
- **The suggestion list no longer hides items** behind its hint line when you move through it with the arrow keys.

## [0.4.0] - 2026-11-30

Compared with 0.3.0: access from another computer, Podman, easier editing in the browser, and more Kubernetes objects and shared editing. Impact: optional

### Security
- **New opt-in network exposure**: `--allow-host` requires an access token for every request and keeps builds local unless `--allow-remote-build`. Without it nothing changes.

### Added
- **Code-editor behaviour**: quote and bracket pairs, indent, comment, move, duplicate and delete lines, and a shortcut window (F1) for Windows/Linux and macOS.
- **More suggestions**: package names by distribution (`tel` → `telnet`), well-known labels, `root` for `USER`; form fields show every choice.
- **Choose which objects** to work on (checkboxes): the editor and problem list show only those, actions apply to them, and they can be saved on their own. One **Select all** checkbox checks or clears every object.
- **Edit objects together**: one namespace, label values changed everywhere, a label added to all. Renaming an object updates references to it.
- **Connection checks**: objects referred to in another namespace are reported; each link is marked fine, mismatched or missing.
- **Folding sections** in both side panels, folded at first (except the object list), with expand and collapse all.
- **Labels and annotations**: add, edit and remove them for objects and Pods, with well-known names.
- **Secret types**: all built-in types to choose from; missing required keys are reported.
- **PersistentVolume storage kinds**: nfs, hostPath, local, csi, iscsi and fc.
- **YAML key names** shown next to form labels (for example `ingressClassName`).
- **Theme choice**: system, light or dark.
- **More form options**: CronJob history limits, time zone, suspend and start deadline; Job completions, parallelism, deadline and TTL; update strategy and others. Counts below 0 are reported.
- **Secret `stringData`**: always offered next to `data`.
- **Name for the web app starter** (Deployment + Service).
- **ServiceAccount and Namespace** objects, with `serviceAccountName` and namespace references checked and followed on rename.
- **PersistentVolume** in the Kubernetes editor, with a link from PersistentVolumeClaim `volumeName`.
- **Podman**: quick start in four languages, tested rootless in CI together with `build --engine podman`. The editor's `Dockerfile` now names its base image in full.
- **`serve --allow-any-ip`** for servers whose address changes (DHCP): any IPv4 address, token still required.
- **`serve --allow-host`** with `CONTAINEREDITOR_ACCESS_TOKEN` for a fixed token, and a README section covering the SSH tunnel and remote access.

### Fixed
- **The CronJob template** now sets the history limits (3 and 1, the Kubernetes defaults).
- **Changing a Secret type updates its data**: keys the new type needs are added and old placeholders removed; values you typed are kept.
- **PersistentVolume storage can be set to "(not set)"**, which removes it.
- **Annotation values are suggested** with their format (for example `30s` for HAProxy timeouts) and checked.
- **Add an init container** from the form, and pick its image from the list.
- **Suggestions fit the object**: `pod-security` is offered only for Namespaces (and left out of shared label edits); annotation keys follow the kind (nginx for Ingress, HAProxy for Route, and so on).
- **Choice lists name their field**, so key and value suggestions are not confused.
- **Choice lists no longer reopen** after a value is picked.
- **The object description card** above the form was removed.
- **Side forms apply while you type**; before, a value took effect only after leaving the field.

## [0.3.0] - 2026-11-30

Compared with 0.2.0: renamed to containereditor, Kubernetes YAML editing, suggestions while typing, and running with Docker alone. Impact: optional

### Breaking
- **The project is now `containereditor`** (was `dockereditor`): command, repository, image name, environment variables (`CONTAINEREDITOR_*`) and browser storage. Reinstall; content autosaved in the browser by 0.2.0 does not carry over.

### Security
- **Container mode listens on all container interfaces.** Outside a container nothing changes. Publish the port on `127.0.0.1` only; see `SECURITY.md`.

### Added
- **Kubernetes YAML editor** (web and `containereditor k8s`): forms and checks for Deployment, StatefulSet, Job, CronJob, Service, ConfigMap, Secret, Ingress, Route and PersistentVolumeClaim, linked with the Dockerfile.
- **Suggestions while typing** in both editors: instructions, keys and values with descriptions, real image tags, names from the file; choices in form fields.
- **Typing an image tag now contacts the registry** to list tags (previously only "Check images" did).
- **One runtime dependency**: `yaml` 2.9.1 (ISC).
- **`Dockerfile` for the editor itself**: web editor and command line without Node.js or npm, with a Docker quick start in four languages.
- **Step-by-step quick start** in the README, with a troubleshooting table.
- **Result path hint** inside the container: `/work` is the mounted folder.
- `serve` now exits promptly on Ctrl+C or `docker stop`.

Known limits: folder output fails on Docker Desktop bind mounts (use archive output there). Tag suggestions for registries other than Docker Hub come from the first 1000 tags the registry returns, so newest tags can be missing.

## [0.2.0] - 2026-11-27

Compared with 0.1.0: real builds, a command line, platform compatibility checks, four languages with English as the default, and project security files. Impact: optional

### Breaking
- **English is now the default language** (0.1.0 was Korean only). Choose 한국어 in the header or use `--lang ko`.
- **Node.js 22 or later** is required.

### Security
- **Browser builds are opt-in** (`--allow-build`) and require a token, same origin, JSON requests and paths inside the workspace.
- **Stricter response headers**: framing and referrers are blocked.
- **Image checks contact only known public registries** (and token services). 0.1.0 contacted any host named in `FROM`. Add your own with `DOCKEREDITOR_REGISTRIES`.

### Added
- **Real builds** with Docker or Podman: local image, image archive or files in a folder. The result location is shown before and after the build.
- **Command line** `dockereditor`: validate, check, preview, new, add, set, remove, from, stage, build, serve.
- **Platform compatibility** table for linux and windows on amd64 and arm64.
- **Windows Dockerfiles**: backslash paths, `cmd` shell, Windows-only checks and a template.
- **Windows Docker daemon support**: builds work when the project is on a different drive than the temporary folder.
- **Languages**: English, Korean, Simplified Chinese, Japanese in the web UI, CLI, README and security policy.
- **Project files**: Apache-2.0 license, security policy, CI on Linux and Windows (amd64, arm64), CodeQL.

### Changed
- The web UI has Result, Compatibility and Build tabs and numbered main steps.
- Selecting an unnamed earlier stage in the Build tab now reports that it cannot be a target instead of building the last stage.

## [0.1.0] - 2026-11-27

First version: a local web editor for Dockerfile / Containerfile (Korean UI). Impact: optional

### Added
- **Editor with validation**: syntax, `USER`, `ARG`/`ENV` and stage reference checks with line numbers.
- **Stage tools**: add, remove, split and extract stages; form editing of settings.
- **FROM check**: image and tag lookup in the registry.
- **Result preview**: stage flow, final process, environment, files and layers without running a build.

[Unreleased]: https://github.com/beomzh/containereditor/compare/v0.9.0...HEAD
[0.9.0]: https://github.com/beomzh/containereditor/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/beomzh/containereditor/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/beomzh/containereditor/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/beomzh/containereditor/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/beomzh/containereditor/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/beomzh/containereditor/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/beomzh/containereditor/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/beomzh/containereditor/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/beomzh/containereditor/releases/tag/v0.1.0
