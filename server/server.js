// Web server: static files, image check and (opt-in) builds. Loopback only unless hosts are allowed
// with --allow-host (then a user name and password are required) or it runs inside a container.

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { getServers } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createChecker, allowedRegistry } from './registry.js';
import { listFiles, readEditorFile, saveEditorFile } from './files.js';
import { detectHelm, runHelm, readOutput, checkFiles } from './helm.js';
import { createStore, registryName, basicCredential } from './registry-store.js';
import { loadAuth } from './auth.js';
import { detectEngine, planBuild, runBuild, commandLines } from './builder.js';
import { LocalizedError } from '../public/core/i18n.js';
import { logger, setVerbose, describeLogFile } from './log.js';
import { createGate, isLoopback, secretToken, loginFrom, localAddresses } from './access.js';

const ROOT = fileURLToPath(new URL('../public', import.meta.url));
// The YAML library's browser build, served from node_modules so no bundler or CDN is needed.
const VENDOR_PREFIX = '/vendor/yaml/';
const VENDOR = join(dirname(createRequire(import.meta.url).resolve('yaml/package.json')), 'browser');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const MAX_BODY = 600 * 1024;
const log = logger('SERVER');
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}
const json = (res, status, value) => send(res, status, JSON.stringify(value));
const fail = (res, status, error) => json(res, status, { key: error.key, params: error.params });

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new LocalizedError('build.badValue', { field: 'body', value: 'too large' });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new LocalizedError('build.badValue', { field: 'body', value: 'JSON' });
  }
}

export function createApp({
  allowBuild = false,
  workspace = process.cwd(),
  token = randomBytes(24).toString('hex'),
  auth = loadAuth(),
  store = createStore({ file: process.env.CONTAINEREDITOR_REGISTRY_FILE || null }),
  checkImage = createChecker(fetch, { auth, store }),
  detect = detectEngine,
  build = runBuild,
  allowHosts = [],
  allowAnyIp = false,
  login = null,
  allowRemoteBuild = false,
  allowFiles = false,
  allowHelm = false,
  helmRunner = runHelm,
  helmDetect = detectHelm,
  allowRegistryAdmin = false,
  adminToken = randomBytes(24).toString('hex'),
  lookup = dnsLookup,
  dnsServers = getServers,
} = {}) {
  const root = resolve(workspace);
  const started = new Date().toISOString();
  let building = false;
  const gate = createGate({ allowHosts, anyIp: allowAnyIp, login });
  // With remote access on, building stays limited to this machine unless allowed explicitly.
  const buildBlocked = (req) => gate.remote && !allowRemoteBuild
    && !(isLoopback(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? ''));

  const sameToken = (value, wanted) => {
    const given = Buffer.from(String(value ?? ''));
    const expected = Buffer.from(wanted);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const authorized = (req) => sameToken(req.headers['x-build-token'], token);
  const sameOrigin = (req) => {
    const origin = req.headers.origin;
    // https covers a TLS reverse proxy in front of this server.
    return !origin || origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`;
  };

  // What the admin screen shows. Passwords never leave the server.
  const registries = () => ({
    persisted: store.persisted,
    added: store.list(),
    fixed: [...new Set([
      ...(process.env.CONTAINEREDITOR_REGISTRIES ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
      ...auth.hosts,
    ])].map((host) => ({ host, login: auth.hosts.includes(host) })),
  });

  // Files of the workspace folder, only with --allow-files.
  async function handleFiles(req, res, url) {
    if (!allowFiles) {
      if (req.method === 'GET' && url.pathname === '/api/files') return json(res, 200, { enabled: false, files: [] });
      return fail(res, 403, new LocalizedError('files.disabled'));
    }
    try {
      if (req.method === 'GET' && url.pathname === '/api/files') return json(res, 200, { enabled: true, folder: root, files: await listFiles(root) });
      if (req.method === 'GET' && url.pathname === '/api/files/content') {
        return json(res, 200, { content: await readEditorFile(root, url.searchParams.get('name') ?? '') });
      }
      if (req.method !== 'POST' || url.pathname !== '/api/files/save') return json(res, 405, { message: 'method not allowed' });
      // A custom header forces a CORS preflight, which is never answered: other sites cannot write.
      if (req.headers['x-editor-request'] !== '1' || !sameOrigin(req)) return json(res, 403, { message: 'cross-origin' });
      if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { message: 'JSON only' });
      const body = await readJson(req);
      await saveEditorFile(root, body.name, body.content, { overwrite: body.overwrite === true });
      return json(res, 200, { saved: body.name });
    } catch (e) {
      if (!e.key) throw e;
      return fail(res, e.key === 'files.exists' ? 409 : 400, e);
    }
  }

  // helm lint and helm template on the files of a chart, only with --allow-helm. One run at a time.
  let helmBusy = false;
  let helmVersion;
  async function handleHelm(req, res, url) {
    // The page asks on every load whether Helm is on: "off" is an answer, not a refusal.
    if (!allowHelm) {
      if (req.method === 'GET' && url.pathname === '/api/helm') return json(res, 200, { enabled: false });
      return fail(res, 403, new LocalizedError('helm.disabled'));
    }
    try {
      if (req.method === 'GET') {
        helmVersion ??= await helmDetect();
        return json(res, 200, { enabled: true, version: helmVersion });
      }
      // A custom header forces a CORS preflight, which is never answered: other sites cannot run it.
      if (req.method !== 'POST' || req.headers['x-editor-request'] !== '1' || !sameOrigin(req)) return json(res, 403, { message: 'cross-origin' });
      if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { message: 'JSON only' });
      const action = url.pathname.endsWith('/lint') ? 'lint' : 'template';
      helmVersion ??= await helmDetect();
      if (!helmVersion) return fail(res, 503, new LocalizedError('helm.run.missing'));
      if (helmBusy) return fail(res, 409, new LocalizedError('helm.run.busy'));
      const body = await readJson(req);
      // The same rules whatever runs Helm: only the files of a chart, of a sensible size.
      checkFiles(body.files);
      helmBusy = true;
      try {
        const result = await helmRunner(body.files, action, { namespace: body.namespace || 'default', release: body.release || 'preview' });
        return json(res, 200, { ok: result.code === 0, action, output: result.stdout, errors: result.stderr, cut: result.cut, findings: readOutput(action, result) });
      } finally {
        helmBusy = false;
      }
    } catch (e) {
      if (!e.key) throw e;
      return fail(res, 400, e);
    }
  }

  // Resolves the name the same way a request would, then asks whether a registry answers there.
  async function checkName(host) {
    const name = host.replace(/:\d+$/, '');
    let timer;
    const result = { host, name, servers: dnsServers(), addresses: [], error: null, registry: null };
    try {
      const slow = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), 10_000); });
      result.addresses = [...new Set((await Promise.race([lookup(name, { all: true }), slow])).map((a) => a.address))];
    } catch (e) {
      result.error = e.code ?? e.name;
    } finally {
      clearTimeout(timer);
    }
    if (!result.error) result.registry = await checkImage.verify(host, store.credential(host) ?? auth.credential(host));
    log('info', `dns check: host=${host} addresses=${result.addresses.join(',') || '-'} error=${result.error ?? '-'}`);
    return result;
  }

  // Adding and removing registries while running. Off unless asked for, and guarded by its own token.
  async function handleRegistries(req, res, path) {
    if (!allowRegistryAdmin) return fail(res, 403, new LocalizedError('admin.disabled'));
    if (!sameToken(req.headers['x-admin-token'], adminToken)) {
      log('warn', `registry admin refused: wrong token from ${req.socket.remoteAddress}`);
      return fail(res, 401, new LocalizedError('admin.badToken'));
    }
    if (!sameOrigin(req)) return json(res, 403, { message: 'cross-origin' });
    if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { message: 'JSON only' });
    try {
      const body = await readJson(req);
      if (path === '/api/registries') return json(res, 200, registries());
      const host = registryName(body.host);
      if (path === '/api/registries/lookup') return json(res, 200, await checkName(host));
      if (path === '/api/registries/remove') {
        if (!store.remove(host)) return fail(res, 404, new LocalizedError('admin.unknown', { host }));
        checkImage.forget?.();
        log('info', `registry removed: host=${host} by=${req.socket.remoteAddress}`);
        return json(res, 200, registries());
      }
      const credential = basicCredential(body.username, body.password);
      const result = await checkImage.verify(host, credential);
      if (!result.ok) return json(res, 422, { key: result.key, params: result.params });
      store.add(host, credential);
      checkImage.forget?.();
      log('info', `registry added: host=${host} login=${result.login} by=${req.socket.remoteAddress}`);
      return json(res, 200, { ...registries(), result: { host, login: result.login, public: allowedRegistry(host) } });
    } catch (e) {
      if (!e.key) throw e;
      return fail(res, 400, e);
    }
  }

  async function handleBuild(req, res, path) {
    if (!allowBuild) return fail(res, 403, new LocalizedError('build.disabled'));
    if (buildBlocked(req)) return fail(res, 403, new LocalizedError('build.remote'));
    // A custom header forces a CORS preflight, which is never answered, so other sites cannot call this.
    if (!authorized(req)) return fail(res, 401, new LocalizedError('build.badToken'));
    if (!sameOrigin(req)) return json(res, 403, { message: 'cross-origin' });

    if (path === '/api/engine') {
      try {
        const daemon = await detect();
        return json(res, 200, { workspace: root, daemon });
      } catch (e) {
        return json(res, 200, { workspace: root, daemon: null, error: { key: e.key, params: e.params } });
      }
    }

    if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { message: 'JSON only' });
    let plan;
    let content;
    try {
      const body = await readJson(req);
      content = body.content;
      if (typeof content !== 'string') throw new LocalizedError('build.badValue', { field: 'content', value: typeof content });
      const { context, output, dest, tag, platform, target, buildArgs, engine } = body;
      const daemon = await detect(engine || undefined);
      // workspace and force are decided by the server, never by the request.
      plan = await planBuild({ context, output, dest, tag, platform, target, buildArgs, workspace: root }, daemon);
    } catch (e) {
      if (!e.key) throw e;
      return fail(res, 400, e);
    }
    const summary = { commands: commandLines(plan), location: plan.location, warnings: plan.warnings, storage: plan.storage, context: plan.context };
    if (path === '/api/plan') return json(res, 200, summary);

    if (building) return fail(res, 409, new LocalizedError('build.busy'));
    building = true;
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });
    // One JSON object per line.
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const emit = (value) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(value)}\n`); };
    emit({ type: 'plan', ...summary });
    try {
      const outcome = await build(plan, content, { onData: (text) => emit({ type: 'log', text }), signal: abort.signal });
      emit({ type: 'done', ...outcome });
    } catch (e) {
      log('error', `build failed to run: ${e.message}`);
      emit({ type: 'done', ok: false, code: -1, message: e.message });
    } finally {
      building = false;
      res.end();
    }
    return undefined;
  }

  return createServer(async (req, res) => {
    try {
      // Reject other host names to stop DNS rebinding.
      if (!gate.hostAllowed(req.headers.host)) return json(res, 403, { message: 'forbidden host' });
      if (req.headers['sec-fetch-site'] === 'cross-site' && req.url.startsWith('/api/')) return json(res, 403, { message: 'cross-site' });
      const url = new URL(req.url, 'http://localhost');
      if (!gate.admit(req, res)) return undefined;

      if (req.method === 'POST' && ['/api/engine', '/api/plan', '/api/build'].includes(url.pathname)) {
        return await handleBuild(req, res, url.pathname);
      }
      if (req.method === 'POST' && ['/api/registries', '/api/registries/add', '/api/registries/remove', '/api/registries/lookup'].includes(url.pathname)) {
        return await handleRegistries(req, res, url.pathname);
      }
      if (['/api/files', '/api/files/content', '/api/files/save'].includes(url.pathname)) return await handleFiles(req, res, url);
      if (['/api/helm', '/api/helm/lint', '/api/helm/template'].includes(url.pathname)) return await handleHelm(req, res, url);
      if (req.method !== 'GET') return json(res, 405, { message: 'method not allowed' });

      // Which build is running, and since when: a container that was not recreated shows an old start time.
      if (url.pathname === '/api/version') return json(res, 200, { version: VERSION, started });
      if (url.pathname === '/api/info') {
        const blocked = allowBuild && buildBlocked(req);
        return json(res, 200, { buildEnabled: allowBuild && !blocked, ...(blocked ? { remoteBuildBlocked: true } : {}), ...(allowRegistryAdmin ? { registryAdmin: true } : {}), ...(allowHelm ? { helm: true } : {}) });
      }
      if (url.pathname === '/api/tags') {
        const repository = url.searchParams.get('repository') ?? '';
        const prefix = url.searchParams.get('prefix') ?? '';
        if (!repository || repository.length > 300 || !/^[\w.-]{0,128}$/.test(prefix)) return json(res, 400, { tags: [] });
        return json(res, 200, { tags: await checkImage.listTags?.(repository, prefix) ?? [] });
      }
      if (url.pathname === '/api/check-image') {
        const ref = url.searchParams.get('ref') ?? '';
        const platform = url.searchParams.get('platform') ?? 'linux/amd64';
        if (!ref || ref.length > 300 || !/^[a-z0-9]+\/[a-z0-9]+(\/[a-z0-9]+)?$/.test(platform)) {
          return json(res, 400, { status: 'invalid', key: 'build.badValue', params: { field: 'ref', value: ref.slice(0, 80) } });
        }
        return json(res, 200, await checkImage(ref, platform));
      }

      const path = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
      const vendor = path.startsWith(VENDOR_PREFIX);
      const base = vendor ? VENDOR : ROOT;
      const file = normalize(join(base, vendor ? path.slice(VENDOR_PREFIX.length) : path));
      if (!file.startsWith(base + sep)) return json(res, 403, { message: 'forbidden' });
      const body = await readFile(file);
      return send(res, 200, body, TYPES[extname(file)] ?? 'application/octet-stream');
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR') return json(res, 404, { message: 'not found' });
      if (e instanceof URIError) return json(res, 400, { message: 'bad request' });
      log('error', `${req.method} ${req.url} failed: ${e.stack}`);
      if (res.headersSent) return res.end();
      return json(res, 500, { message: 'internal error' });
    }
  });
}

/**
 * Starts the server. Returns `url` for this machine and, with remote access, `remoteUrls`.
 * Inside a container in any-IP mode the host's address is unknown, so the URL has SERVER-IP.
 */
export function serve({ port = 4173, container = process.env.CONTAINEREDITOR_CONTAINER === '1', ...options } = {}) {
  setVerbose(true);
  log('info', `Container Editor v${VERSION}`);
  describeLogFile();
  const allowHosts = options.allowHosts ?? [];
  const anyIp = Boolean(options.allowAnyIp);
  const remote = anyIp || allowHosts.length > 0;
  const login = options.login ?? null;
  if (remote && !login) throw new LocalizedError('remote.needPassword');
  // A published port reaches a container on its external interface.
  const host = container || remote ? '0.0.0.0' : '127.0.0.1';
  if (container && !remote) log('warn', 'listening on all container interfaces; publish the port as -p 127.0.0.1:4173:4173');
  if (remote) log('warn', `remote access is on for ${[...allowHosts, ...(anyIp ? ['any IPv4 address'] : [])].join(', ')}; traffic is not encrypted (HTTP)`);
  const token = randomBytes(24).toString('hex');
  // A token from the environment survives restarts; otherwise a new one is printed each start.
  const adminToken = options.allowRegistryAdmin ? secretToken(options.adminToken, 'CONTAINEREDITOR_ADMIN_TOKEN') : null;
  const extra = process.env.CONTAINEREDITOR_REGISTRIES;
  if (extra) log('info', `extra registries from CONTAINEREDITOR_REGISTRIES: ${extra}`);
  if (options.allowHelm) log('warn', 'helm is on: the files of a chart sent from the page are run through helm lint and helm template');
  if (options.allowFiles) log('warn', `server files are on: Dockerfile and YAML files in ${resolve(options.workspace ?? process.cwd())} can be read and written`);
  if (options.allowRegistryAdmin) log('warn', 'registry admin is on: the admin token can add registries and logins while running');
  const server = createApp({ ...options, allowHosts, login, token, ...(adminToken ? { adminToken } : {}) });
  return new Promise((done, failed) => {
    server.once('error', failed);
    server.listen(port, host, () => {
      const address = (name) => {
        const url = new URL(`http://${name}:${server.address().port}/`);
        // The build token travels in the fragment, which browsers never send to servers.
        if (options.allowBuild && (name === 'localhost' || options.allowRemoteBuild)) url.hash = `token=${token}`;
        return url.href;
      };
      let ips = [];
      if (anyIp) ips = container ? [] : localAddresses().filter((ip) => !allowHosts.includes(ip));
      const remoteUrls = [...allowHosts, ...ips].map(address);
      // The placeholder cannot go through URL, which would lowercase it.
      if (anyIp && container) remoteUrls.push(address('server-ip.invalid').replace('server-ip.invalid', 'SERVER-IP'));
      done({ server, url: address('localhost'), remoteUrls, adminToken });
    });
  });
}

// `node server/server.js` (npm start): editor without build support.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve({ port: Number(process.env.PORT ?? 4173), login: loginFrom(process.env) })
    .then(({ url }) => console.log(`Web editor: ${url}`))
    .catch((e) => { log('error', `cannot start: ${e.message}`); process.exit(1); });
}
