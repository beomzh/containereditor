// Reads image:tag existence and config from a container registry (Registry HTTP API v2).

import { parseImageRef } from '../public/core/imageref.js';
import { loadAuth } from './auth.js';
import { createStore } from './registry-store.js';
import { logger } from './log.js';

const ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

// The registry host comes from the file being edited, so only known public registries are
// contacted. Add private ones with CONTAINEREDITOR_REGISTRIES=host[:port],host2
const PUBLIC_REGISTRIES = [
  'registry-1.docker.io', 'ghcr.io', 'quay.io', 'gcr.io', 'public.ecr.aws', 'mcr.microsoft.com',
  'registry.k8s.io', 'registry.access.redhat.com', 'registry.redhat.io', 'registry.gitlab.com',
  'docker.elastic.co', 'nvcr.io', 'cgr.dev',
];
const PUBLIC_SUFFIXES = ['.gcr.io', '.pkg.dev', '.azurecr.io'];
// Token services that live on a different host than their registry.
const TOKEN_HOSTS = ['auth.docker.io', 'gitlab.com', 'sso.redhat.com'];
// The one other host each of these registries may receive its own password.
const LOGIN_HOSTS = { 'registry-1.docker.io': 'auth.docker.io', 'registry.gitlab.com': 'gitlab.com', 'registry.redhat.io': 'sso.redhat.com' };

export function allowedRegistry(host, extra = process.env.CONTAINEREDITOR_REGISTRIES ?? '') {
  const added = extra.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  const name = host.toLowerCase();
  return PUBLIC_REGISTRIES.includes(name) || added.includes(name) || PUBLIC_SUFFIXES.some((s) => name.endsWith(s));
}

const registryHost = (registry) => (registry === 'docker.io' ? 'registry-1.docker.io' : registry);

const TIMEOUT_MS = 10_000;
const CACHE_MS = 10 * 60_000;
const cache = new Map();

const log = logger('REGISTRY');

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const namedAtStart = (host) => (process.env.CONTAINEREDITOR_REGISTRIES ?? '').toLowerCase().split(',').map((h) => h.trim()).includes(host.toLowerCase());
// Which message explains a failed connection.
const failureKey = (reason) => (/ENOTFOUND|EAI_AGAIN/.test(String(reason)) ? 'reg.dns' : untrusted(reason) ? 'reg.tls' : 'reg.network');
const untrusted = (reason) => /CERT|SELF_SIGNED|UNABLE_TO_(VERIFY|GET)|ERR_TLS/.test(String(reason));

export function createChecker(fetchImpl = fetch, { auth = loadAuth(), store = createStore() } = {}) {
  const request = (url, options = {}) => fetchImpl(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });

  // A registry the operator logged in to is one they want to be contacted.
  const allowed = (host) => allowedRegistry(host) || store.has(host) || auth.hosts.includes(host.toLowerCase());
  // A login added while running replaces the one from the file for the same registry.
  const credentialFor = (host, repository) => store.credential(host) ?? auth.credential(host, repository);
  const loggedIn = (parsed) => Boolean(credentialFor(registryHost(parsed.registry), parsed.repository));

  // On 401, answer with a token (using the login for this registry, if any) and retry once.
  async function authed(url, options, session) {
    const headers = { ...options.headers, ...(session.authorization ? { Authorization: session.authorization } : {}) };
    const res = await request(url, { ...options, headers });
    if (res.status !== 401 || session.authorization) return res;
    const challenge = res.headers.get('www-authenticate') ?? '';
    const host = new URL(url).host;
    // A registry being verified brings its own login, which is not stored yet.
    const login = session.credential === undefined ? credentialFor(host, session.repository) : session.credential;
    if (/^Basic /i.test(challenge) && login) {
      session.authorization = `Basic ${login}`;
      return authed(url, options, session);
    }
    if (!/^Bearer /i.test(challenge)) return res;
    const params = Object.fromEntries([...challenge.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    if (!params.realm?.startsWith('https://')) return res;
    const tokenUrl = new URL(params.realm);
    if (tokenUrl.host !== host && !TOKEN_HOSTS.includes(tokenUrl.host) && !allowed(tokenUrl.host)) {
      log('warn', `token service refused: ${tokenUrl.host}`);
      return res;
    }
    for (const key of ['service', 'scope']) if (params[key]) tokenUrl.searchParams.set(key, params[key]);
    // The password goes only to the registry itself, its known login service, or a host named by the operator.
    const trusted = tokenUrl.host === host || LOGIN_HOSTS[host] === tokenUrl.host
      || namedAtStart(tokenUrl.host) || store.has(tokenUrl.host);
    if (login && !trusted) log('warn', `login not sent to ${tokenUrl.host}; add it to CONTAINEREDITOR_REGISTRIES if it serves ${host}`);
    const tokenRes = await request(tokenUrl, login && trusted ? { headers: { Authorization: `Basic ${login}` } } : {});
    if (!tokenRes.ok) return res;
    const body = await tokenRes.json();
    const token = body.token ?? body.access_token;
    if (!token) return res;
    session.authorization = `Bearer ${token}`;
    return authed(url, options, session);
  }

  async function suggestTags(repository, tag) {
    try {
      const stem = tag.split(/[-.]/)[0];
      const url = new URL(`https://hub.docker.com/v2/repositories/${repository}/tags`);
      url.searchParams.set('page_size', '100');
      url.searchParams.set('name', stem);
      const res = await request(url, {});
      if (!res.ok) return [];
      const names = ((await res.json()).results ?? []).map((r) => r.name);
      // Tags starting with the same version first, then by closeness to the input
      const score = (name) => (name.startsWith(stem) ? 0 : 1000) + editDistance(name, tag);
      return names.sort((a, b) => score(a) - score(b)).slice(0, 8);
    } catch (e) {
      log('warn', `tag suggestion failed: repo=${repository} reason=${e.message}`);
      return [];
    }
  }

  async function readConfig(base, reference, session, platform) {
    const get = async (path) => authed(`${base}${path}`, { headers: { Accept: ACCEPT } }, session);
    let res = await get(`/manifests/${reference}`);
    if (!res.ok) return { configError: `manifest HTTP ${res.status}` };
    let manifest = await res.json();
    let platforms = [];
    if (Array.isArray(manifest.manifests)) {
      const items = manifest.manifests.filter((m) => m.platform && m.platform.os !== 'unknown');
      const label = (p) => [p.os, p.architecture, p.variant].filter(Boolean).join('/');
      platforms = [...new Set(items.map((m) => label(m.platform)))];
      const [os, arch, variant] = platform.split('/');
      const match = items.find((m) => m.platform.os === os && m.platform.architecture === arch
        && (!variant || m.platform.variant === variant));
      if (!match) return { platforms, platformMissing: true };
      res = await get(`/manifests/${match.digest}`);
      if (!res.ok) return { platforms, configError: `manifest HTTP ${res.status}` };
      manifest = await res.json();
    }
    if (!manifest.config?.digest) return { platforms };
    const blob = await get(`/blobs/${manifest.config.digest}`);
    if (!blob.ok) return { platforms, configError: `config HTTP ${blob.status}` };
    const image = await blob.json();
    const size = (manifest.layers ?? []).reduce((sum, l) => sum + (l.size ?? 0), 0);
    const actual = [image.os, image.architecture].filter(Boolean).join('/');
    return {
      platforms: platforms.length ? platforms : [actual],
      platformMissing: platforms.length === 0 && actual !== platform.split('/').slice(0, 2).join('/'),
      os: image.os,
      config: image.config ?? {},
      compressedSize: size,
      layerCount: manifest.layers?.length ?? 0,
    };
  }

  async function lookup(ref, platform) {
    const parsed = parseImageRef(ref);
    if (!parsed.ok) return { status: 'invalid', key: parsed.key, params: parsed.params };
    const { registry, repository } = parsed;
    const reference = parsed.digest ?? parsed.tag;
    const host = registryHost(registry);
    if (!allowed(host)) return { status: 'blocked', registry, repository, reference: parsed.digest ?? parsed.tag, key: 'reg.notAllowed', params: { host } };
    const base = `https://${host}/v2/${repository}`;
    const session = { repository };
    const info = { registry, repository, reference };

    const head = await authed(`${base}/manifests/${reference}`, { method: 'HEAD', headers: { Accept: ACCEPT } }, session);
    if (head.status === 200) {
      let detail = {};
      try {
        detail = await readConfig(base, reference, session, platform);
      } catch (e) {
        log('warn', `config read failed: ref=${ref} reason=${e.message}`);
        detail = { configError: e.message };
      }
      return { status: 'exists', ...info, digest: head.headers.get('docker-content-digest'), ...detail };
    }
    if (head.status === 404) {
      const suggestions = registry === 'docker.io' && !parsed.digest ? await suggestTags(repository, parsed.tag) : [];
      return { status: 'not_found', ...info, suggestions, key: 'reg.notFound' };
    }
    if (head.status === 401 || head.status === 403) {
      return { status: 'auth_required', ...info, key: loggedIn(parsed) ? 'reg.authFailed' : 'reg.auth' };
    }
    if (head.status === 429) return { status: 'rate_limited', ...info, key: 'reg.rate' };
    return { status: 'error', ...info, key: 'reg.http', params: { status: head.status } };
  }

  const tagCache = new Map();

  /** Tags of a repository for completion. Returns [] when they cannot be read. */
  async function listTags(repository, prefix = '') {
    const parsed = parseImageRef(repository);
    if (!parsed.ok || parsed.explicitTag || parsed.digest) return [];
    const host = registryHost(parsed.registry);
    if (!allowed(host)) return [];
    const key = `${parsed.registry}/${parsed.repository}|${prefix}`;
    const hit = tagCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.tags;
    try {
      let names;
      // Docker Hub's search API takes no registry login, so private repositories use the registry API.
      if (parsed.registry === 'docker.io' && !loggedIn(parsed)) {
        const url = new URL(`https://hub.docker.com/v2/repositories/${parsed.repository}/tags`);
        url.searchParams.set('page_size', '100');
        if (prefix) url.searchParams.set('name', prefix);
        const res = await request(url, {});
        if (!res.ok) return [];
        names = ((await res.json()).results ?? []).map((r) => r.name);
      } else {
        const res = await authed(`https://${host}/v2/${parsed.repository}/tags/list?n=1000`, {}, { repository: parsed.repository });
        if (!res.ok) return [];
        names = (await res.json()).tags ?? [];
      }
      // The typed tag itself, then its variants ("22-alpine"), then longer versions ("22.23").
      const rank = (n) => (n === prefix ? 0 : prefix && n.startsWith(`${prefix}-`) ? 1 : n.startsWith(prefix) ? 2 : 3);
      const tags = names.filter((n) => typeof n === 'string' && /^[\w.-]{1,128}$/.test(n) && n.includes(prefix))
        .sort((a, b) => rank(a) - rank(b) || a.length - b.length || b.localeCompare(a, 'en', { numeric: true }))
        .slice(0, 40);
      if (tagCache.size > 500) tagCache.clear();
      tagCache.set(key, { at: Date.now(), tags });
      return tags;
    } catch (e) {
      log('warn', `tag list failed: repo=${repository} reason=${e.message}`);
      return [];
    }
  }

  async function checkImage(ref, platform = 'linux/amd64') {
    const key = `${ref}|${platform}`;
    const hit = cache.get(key);
    if (fetchImpl === fetch && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    let value;
    try {
      value = await lookup(ref, platform);
    } catch (e) {
      const reason = e.cause?.code ?? e.name;
      log('error', `check failed: ref=${ref} reason=${reason} ${e.message}`);
      return { status: 'error', key: failureKey(reason), params: { reason } };
    }
    const missing = value.platformMissing ? ` platformMissing=true available=${(value.platforms ?? []).join(',')}` : '';
    log('info', `ref=${ref} platform=${platform} status=${value.status}${missing}`);
    if (fetchImpl === fetch && (value.status === 'exists' && !value.configError || value.status === 'not_found')) {
      cache.set(key, { at: Date.now(), value });
    }
    return value;
  }

  /**
   * Connects to a registry the operator wants to add, and logs in when a credential is given.
   * { ok: true, login: 'verified' | 'none' | 'needed' | 'unchecked' } or { ok: false, key, params }.
   */
  async function verify(host, credential = null) {
    const url = `https://${host}/v2/`;
    try {
      const first = await request(url, {});
      if (first.status === 200) return { ok: true, login: credential ? 'unchecked' : 'none' };
      if (first.status !== 401) return { ok: false, key: 'admin.notRegistry', params: { status: first.status } };
      if (!credential) return { ok: true, login: 'needed' };
      const res = await authed(url, {}, { repository: '', credential });
      if (res.status === 200) return { ok: true, login: 'verified' };
      return { ok: false, key: 'admin.loginFailed', params: { status: res.status } };
    } catch (e) {
      const reason = e.cause?.code ?? e.name;
      log('warn', `verify failed: host=${host} reason=${reason}`);
      return { ok: false, key: failureKey(reason), params: { reason } };
    }
  }

  checkImage.listTags = listTags;
  checkImage.verify = verify;
  // Answers obtained with a removed login must not be served again.
  checkImage.forget = () => { cache.clear(); tagCache.clear(); };
  return checkImage;
}
