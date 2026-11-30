// Completion candidates for a Dockerfile at a cursor position.
// Returns { from, items: [{ label, insert, detail, params? }], tagQuery? }.
// "$0" in insert marks where the cursor goes after inserting. `free` means any other value is also
// valid, so Enter must not silently replace what was typed.

import { INSTRUCTIONS, parse, splitStages, parsePairs } from './parser.js';
import { PLATFORMS } from './platforms.js';
import { packagesFor } from './packages.js';

export const LABEL_KEYS = [
  'name', 'vendor', 'summary', 'description', 'version', 'release', 'maintainer', 'url', 'vcs-ref', 'build-date',
  'org.opencontainers.image.title', 'org.opencontainers.image.description', 'org.opencontainers.image.version',
  'org.opencontainers.image.vendor', 'org.opencontainers.image.authors', 'org.opencontainers.image.source',
  'org.opencontainers.image.url', 'org.opencontainers.image.documentation', 'org.opencontainers.image.licenses',
  'org.opencontainers.image.revision', 'org.opencontainers.image.created',
  'io.k8s.display-name', 'io.k8s.description', 'io.openshift.tags', 'io.openshift.expose-services',
];

// Command-line and network troubleshooting tools, with what each one contains.
const TOOL_IMAGES = {
  'registry.k8s.io/kubectl:v1.37.3': 'c.img.kubectl',
  'alpine/k8s:1.37.3': 'c.img.k8s',
  'nicolaka/netshoot:v0.17': 'c.img.netshoot',
  'curlimages/curl:8.23.0': 'c.img.curl',
  'busybox:1.37': 'c.img.busybox',
  'registry.access.redhat.com/ubi9/ubi:latest': 'c.img.ubi',
};
export const imageDetail = (name) => TOOL_IMAGES[name] ?? 'c.image';

export const COMMON_IMAGES = [
  'alpine:3.22', 'ubuntu:24.04', 'debian:bookworm-slim', 'node:22-alpine', 'node:24-alpine',
  'python:3.12-slim', 'python:3.13-slim', 'golang:1.23-alpine', 'eclipse-temurin:21-jre', 'maven:3.9-eclipse-temurin-21', 'gradle:9-jdk21', 'rust:1-slim-bookworm', 'gcr.io/distroless/cc-debian12:nonroot',
  'nginx:1.27-alpine', 'nginxinc/nginx-unprivileged:1.27-alpine', 'httpd:2.4', 'redis:7-alpine', 'postgres:16-alpine',
  'gcr.io/distroless/static-debian12:nonroot', 'gcr.io/distroless/python3-debian12:nonroot',
  'registry.access.redhat.com/ubi9/ubi-minimal:latest', 'mcr.microsoft.com/windows/nanoserver:ltsc2025',
  ...Object.keys(TOOL_IMAGES), 'scratch',
];

// Red Hat UBI Source-to-Image builder images (they carry the S2I assemble and run scripts).
export const S2I_IMAGES = [
  'nodejs-22:1', 'nodejs-24:1', 'python-312:1', 'openjdk-17:latest', 'openjdk-21:latest', 'go-toolset:latest', 'nginx-126:1', 'httpd-24:1', 'php-83:1', 'ruby-33:1',
].map((name) => `registry.access.redhat.com/ubi9/${name}`);

const SNIPPETS = {
  FROM: 'FROM $0', RUN: 'RUN $0', CMD: 'CMD ["$0"]', ENTRYPOINT: 'ENTRYPOINT ["$0"]', COPY: 'COPY $0', ADD: 'ADD $0',
  ENV: 'ENV $0', ARG: 'ARG $0', WORKDIR: 'WORKDIR /$0', USER: 'USER $0', EXPOSE: 'EXPOSE $0', LABEL: 'LABEL $0',
  VOLUME: 'VOLUME ["$0"]', HEALTHCHECK: 'HEALTHCHECK $0', SHELL: 'SHELL ["$0", "-c"]', STOPSIGNAL: 'STOPSIGNAL $0',
  ONBUILD: 'ONBUILD $0',
};

const RUN_SNIPPETS = [
  'apt-get update && apt-get install -y --no-install-recommends $0 && rm -rf /var/lib/apt/lists/*',
  'apk add --no-cache $0', 'dnf install -y $0 && dnf clean all', 'npm ci --omit=dev',
  'pip install --no-cache-dir -r requirements.txt', 'useradd --system --uid 10001 $0', 'adduser -D -u 10001 $0',
];

const item = (label, detail, insert = label) => ({ label, insert, detail });

/** The logical instruction around the cursor, following line continuations. */
function context(text, cursor, escape) {
  const before = text.slice(0, cursor);
  const lines = before.split('\n');
  let start = lines.length - 1;
  const continues = (l) => l.trimEnd().endsWith(escape);
  while (start > 0 && continues(lines[start - 1])) start--;
  const logical = lines.slice(start).map((l, i, all) => (i < all.length - 1 ? l.trimEnd().slice(0, -1) : l)).join(' ');
  return { logical: logical.replace(/^\s+/, ''), firstLine: lines.length - 1 === start };
}

export function completeDockerfile(text, cursor) {
  const parsed = parse(text);
  const { logical, firstLine } = context(text, cursor, parsed.escape);
  const before = text.slice(0, cursor);
  const word = /[^\s="'[\],]*$/.exec(before)[0];
  const from = cursor - word.length;
  const lineText = before.slice(before.lastIndexOf('\n') + 1);
  const none = { from, items: [] };
  if (lineText.trimStart().startsWith('#')) return none;

  const { globals, stages } = splitStages(parsed);
  const cursorLine = before.split('\n').length;
  const stageIndex = stages.reduce((found, s) => (s.from.startLine <= cursorLine ? s.index : found), -1);
  const stage = stages[stageIndex];
  const earlier = stages.slice(0, Math.max(stageIndex, 0)).filter((s) => s.name).map((s) => s.name);

  const done = (items, extra = {}) => {
    const needle = word.toLowerCase();
    const matches = (i, test) => [i.label, ...(i.search ?? [])].some((s) => test(s.toLowerCase()));
    const starts = items.filter((i) => matches(i, (s) => s.startsWith(needle)));
    const contains = items.filter((i) => !starts.includes(i) && matches(i, (s) => s.includes(needle)));
    return { from, items: [...starts, ...contains].filter((i) => i.insert !== word), ...extra };
  };

  // Instruction name at the start of a line.
  if (firstLine && /^[A-Za-z]*$/.test(logical)) {
    return done(INSTRUCTIONS.filter((k) => k !== 'MAINTAINER').map((k) => item(k, `c.${k}`, SNIPPETS[k])));
  }

  const keyword = logical.split(/\s+/)[0].toUpperCase();
  const rest = logical.slice(keyword.length).replace(/^\s+/, '');
  const tokens = rest.split(/\s+/);
  const finished = tokens.slice(0, -1); // tokens already completed before the current word
  const positional = finished.filter((t) => !t.startsWith('--'));

  // ${VAR} / $VAR
  const variable = /\$\{?([A-Za-z_]\w*)?$/.exec(before);
  if (variable) {
    const names = new Set();
    const visible = keyword === 'FROM' ? globals : (stage?.instructions ?? []).filter((i) => i.startLine < cursorLine);
    for (const ins of visible) {
      if (ins.keyword !== 'ARG' && ins.keyword !== 'ENV') continue;
      for (const { key } of parsePairs(ins, parsed.escape).pairs) names.add(key);
    }
    const dollar = before.lastIndexOf('$');
    const items = [...names].filter((n) => n.startsWith(variable[1] ?? '')).map((n) => item(`\${${n}}`, 'c.variable'));
    return { from: dollar, items };
  }

  // Options go before the first argument.
  if (positional.length === 0 && (word.startsWith('--') || (rest === '' && word === ''))) {
    const flags = {
      FROM: [item('--platform=', 'c.platformFlag')],
      COPY: [item('--from=', 'c.from'), item('--chown=', 'c.chown'), item('--chmod=', 'c.chmod'), item('--link', 'c.link', '--link ')],
      ADD: [item('--chown=', 'c.chown'), item('--chmod=', 'c.chmod'), item('--link', 'c.link', '--link ')],
      RUN: [item('--mount=type=cache,target=', 'c.mountCache'), item('--mount=type=secret,id=', 'c.mountSecret'),
        item('--mount=type=bind,source=.,target=', 'c.mountBind'), item('--network=none', 'c.network')],
      HEALTHCHECK: [item('--interval=30s', 'c.interval'), item('--timeout=3s', 'c.timeout'), item('--retries=3', 'c.retries'), item('--start-period=10s', 'c.startPeriod')],
    }[keyword] ?? [];
    if (word.startsWith('--')) {
      if (word.startsWith('--platform=')) return done([...PLATFORMS, '$BUILDPLATFORM'].map((p) => item(`--platform=${p}`, 'c.platform', `--platform=${p} `)));
      if (word.startsWith('--from')) return done(earlier.map((n) => item(`--from=${n}`, 'c.stage', `--from=${n} `)).concat(item('--from=', 'c.from')));
      return done(flags);
    }
  }

  // "--from=" splits the word at "=", so look at what precedes it.
  const flag = /--([a-z-]+)=$/.exec(before.slice(0, from))?.[1];
  if (flag === 'from') return done(earlier.map((n) => item(n, 'c.stage', `${n} `)));
  if (flag === 'platform') return done([...PLATFORMS, '$BUILDPLATFORM'].map((p) => item(p, 'c.platform', `${p} `)));
  if (flag === 'chown') return done(users().concat(item('1000:1000', 'c.uid')));

  switch (keyword) {
    case 'FROM': {
      if (positional.length === 0) {
        // After "name:" offer that repository's tags, fetched by the caller.
        const colon = word.lastIndexOf(':');
        const tagQuery = colon > word.lastIndexOf('/') && !word.includes('$') ? { repository: word.slice(0, colon), prefix: word.slice(colon + 1) } : null;
        return done([...earlier.map((n) => item(n, 'c.stage')), ...COMMON_IMAGES.map((n) => item(n, imageDetail(n))), ...S2I_IMAGES.map((n) => item(n, 'c.s2i'))], { free: true, ...(tagQuery ? { tagQuery } : {}) });
      }
      if (positional.length === 1) return done([item('AS', 'c.as', 'AS ')]);
      return none;
    }
    case 'USER':
      return done([...users(), item('root', 'c.userRoot'), item('0', 'c.userRoot'), item('node', 'c.userCommon'), item('nobody', 'c.userCommon'), item('nonroot:nonroot', 'c.userCommon'), item('1000:1000', 'c.uid'), item('10001', 'c.uid')], { free: true });
    case 'EXPOSE':
      return done(['80', '443', '3000', '5000', '8000', '8080', '8443', '9090', '53/udp'].map((p) => item(p, 'c.port')), { free: true });
    case 'WORKDIR':
      return done(['/app', '/src', '/srv', '/opt/app', '/usr/src/app'].map((p) => item(p, 'c.path')), { free: true });
    case 'STOPSIGNAL':
      return done(['SIGTERM', 'SIGINT', 'SIGQUIT', 'SIGHUP', 'SIGKILL'].map((s) => item(s, 'c.STOPSIGNAL')));
    case 'RUN': {
      // Package names for the install command the cursor is in.
      const command = rest.split(/&&|\|\||;|\|/).at(-1);
      const packages = word.startsWith('-') ? null : packagesFor(command);
      if (packages && (word === '' ? /\s$/.test(before) : true) && !/^(install|add|i)$/.test(word)) {
        return done(packages.map((p) => ({ ...item(p.name, 'c.pkg'), params: { tool: p.tool }, search: p.tool.split(' ') })), { free: true });
      }
      return positional.length === 0 ? done(RUN_SNIPPETS.map((s) => item(s.replace('$0', '…'), 'c.snippet', s)), { free: true }) : none;
    }
    case 'LABEL':
      if (word.includes('=') || /=\s*["'][^"']*$/.test(before)) return none;
      return done(LABEL_KEYS.map((k) => item(k, 'c.labelKey', `${k}="$0"`)), { free: true });
    case 'CMD':
    case 'ENTRYPOINT':
      return positional.length === 0 && !rest.startsWith('[') ? done([item('["…"]', 'c.execForm', '["$0"]')]) : none;
    case 'HEALTHCHECK':
      return done([item('CMD', 'c.healthCmd', 'CMD $0'), item('NONE', 'c.healthNone')]);
    case 'SHELL':
      return done([item('["/bin/bash", "-c"]', 'c.snippet'), item('["/bin/sh", "-c"]', 'c.snippet'), item('["powershell", "-Command"]', 'c.snippet')]);
    case 'ONBUILD':
      return positional.length === 0 ? done(['RUN', 'COPY', 'ADD', 'ENV', 'WORKDIR', 'USER'].map((k) => item(k, `c.${k}`, `${k} `))) : none;
    default:
      return none;
  }

  // Users this file creates with useradd / adduser.
  function users() {
    const names = new Set();
    for (const ins of parsed.instructions.filter((i) => i.keyword === 'RUN')) {
      for (const command of [ins.args, ...ins.heredocs.flatMap((d) => d.lines)].join('\n').split(/&&|;|\n|\|\|/)) {
        const m = /\b(?:useradd|adduser)\b(.*)/.exec(command);
        const last = m?.[1].trim().split(/\s+/).at(-1);
        if (last && /^[a-z_][a-z0-9_-]*$/.test(last)) names.add(last);
      }
    }
    return [...names].map((n) => item(n, 'c.userExisting'));
  }
}
