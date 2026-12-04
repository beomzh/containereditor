# Security Policy

English | [한국어](SECURITY.ko.md) | [简体中文](SECURITY.zh-CN.md) | [日本語](SECURITY.ja.md)

## Reporting a vulnerability

Please **do not** open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Include the version, operating system and architecture, and steps to reproduce.

## Supported versions

Only the latest minor release receives security fixes until 1.0.

## Security model

| Area | Behaviour |
|---|---|
| Network exposure | The web server listens on `127.0.0.1` and rejects other `Host` names. In the container image (`CONTAINEREDITOR_CONTAINER=1`) it listens on all container interfaces; publish it as `-p 127.0.0.1:4173:4173`. |
| Remote access | Off by default for the command line and `docker run`; **on by default in the Compose files**. `--allow-host` or `--allow-any-ip` listens on all IPv4 interfaces, accepts only localhost, the listed `Host` names and (with `--allow-any-ip`) IPv4 literals, never other domain names, and refuses to start without a password. Every request needs HTTP Basic authentication (`CONTAINEREDITOR_USER`, `CONTAINEREDITOR_PASSWORD`, 8+ characters); after 10 failures an address waits a minute. Builds stay limited to local requests unless `--allow-remote-build`. |
| Builds from the browser | Off unless started with `--allow-build`. Require a random token (passed in the URL fragment, sent as a custom header), reject other origins, accept JSON only. |
| Paths | Browser builds keep the context and the destination inside `--workspace`, following symlinks. Existing files and non-empty folders are never overwritten. |
| Commands | Docker/Podman are started without a shell. Your Dockerfile is written to a temporary file that is removed after the build. |
| Outbound requests | When you check images (and `preview --online`) or type an image tag in an editor (tag suggestions), over HTTPS: known public registries named in `FROM`, their token services, and Docker Hub for tag suggestions. Any other host is contacted only if listed in `CONTAINEREDITOR_REGISTRIES`. No telemetry. |
| Credentials | Registry logins are read only from the file named by `CONTAINEREDITOR_AUTH_FILE`, kept in memory, never logged or sent to the browser, and sent over HTTPS only to that registry (and its login service). Anyone who can use the editor can then look up images that account can read, including their environment settings: use a read-only account. Builds use Docker/Podman’s own configuration. |
| Registry admin | Off unless started with `--allow-registry-admin`. Needs its own token (printed at start, never in a URL), rejects other origins, accepts JSON only. A registry is stored only after the server reached it and any login worked. Passwords are never logged or returned. `CONTAINEREDITOR_REGISTRY_FILE` stores them base64 encoded (not encrypted) with mode 600. The admin token holder can make the server contact any host. |
| Dependencies | One runtime package, `yaml` (ISC, no dependencies of its own), pinned with a lock file. |
| Logs | Written to stderr, and to `CONTAINEREDITOR_LOG_FILE` when set (mode 600, rotated by size). They contain image names and client addresses, never passwords or tokens. The start messages on the console, which include tokens, are not written to the file. |
| Server files | Off unless `--allow-files`. Anyone who can sign in can then read and write Dockerfile, YAML and JSON files directly in the workspace folder (which may hold Secrets). Symbolic links are not followed, other names are refused, writes need a custom header and the same origin. |
| Helm | Off unless `--allow-helm`. The server runs `helm lint` and `helm template` on the files a page sends: chart files only (`Chart.yaml`, `values.yaml`, `templates/…`, `crds/…`, `charts/…`, at most 200 files and 1 MB), in a temporary folder that is removed, with a small environment and no cluster; a `values.schema.json` that refers outside itself is refused, 20 seconds at most, one run at a time; writes need a custom header and the same origin. Templates are code for Helm, so anyone who may use the editor can make Helm render what they write. |
| Kubernetes YAML | Files are edited only; no cluster is contacted. Documents containing a Secret are not autosaved in the browser. |

## What it does not protect against

- Remote access uses plain HTTP: the password (sent with every request) and everything you edit can be read by others on the network path. There is one user and no password policy beyond its length.
- **A build runs the commands in the Dockerfile.** Build only files you trust.
- Mounting `/var/run/docker.sock` into the container gives it full control of the host.
- If the container port is published without `127.0.0.1:`, other machines can reach the editor and forge the `Host` name.
- The workspace limit applies to the paths this tool chooses, not to what a build does inside the engine.
- Hosts you add to `CONTAINEREDITOR_REGISTRIES` are contacted for any file you check.
- Anyone who has the printed URL with the token, and can reach your local port, can build in the workspace. Do not share it.
- Other users of the same machine who can reach `localhost` can use the image check. Builds still need the token.
