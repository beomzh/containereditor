import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore, registryName, basicCredential } from '../server/registry-store.js';
import { createChecker } from '../server/registry.js';
import { createApp } from '../server/server.js';
import { NO_AUTH } from '../server/auth.js';
import { main } from '../bin/cli.js';

const HOST = 'registry.local:5000';
const CRED = Buffer.from('reader:test-password').toString('base64');

/** A registry that wants the Basic login above. */
const fakeRegistry = (seen = []) => async (url, options = {}) => {
  const auth = options.headers?.Authorization ?? null;
  seen.push({ url: String(url), auth });
  if (auth !== `Basic ${CRED}`) return new Response('', { status: 401, headers: { 'www-authenticate': 'Basic realm="r"' } });
  return new Response('{"tags":["1.0"]}', { status: 200 });
};

test('registry names and logins are validated', () => {
  assert.equal(registryName('https://Harbor.Example.com/'), 'harbor.example.com');
  assert.equal(registryName('registry.local:5000'), HOST);
  assert.equal(registryName('docker.io'), 'registry-1.docker.io');
  for (const bad of ['', 'a b', 'harbor.example.com/project', 'http://user@host', '-x', 'host:port']) {
    assert.throws(() => registryName(bad), { key: 'admin.badHost' }, bad);
  }
  assert.equal(basicCredential('reader', 'test-password'), CRED);
  assert.equal(basicCredential('', ''), null);
  assert.throws(() => basicCredential('reader', ''), { key: 'admin.badLogin' });
  assert.throws(() => basicCredential('a:b', 'x'), { key: 'admin.badLogin' });
});

test('the store keeps registries in an owner-only file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'store-'));
  const file = join(dir, 'registries.json');
  const store = createStore({ file });
  store.add(HOST, CRED);
  store.add('open.local', null);
  if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(createStore({ file }).list(), [{ host: HOST, username: 'reader' }, { host: 'open.local', username: null }]);
  assert.equal(store.remove(HOST), true);
  assert.equal(store.remove(HOST), false);
  assert.ok(!(await readFile(file, 'utf8')).includes(CRED));

  // A file that cannot be written changes nothing.
  const broken = createStore({ file: join(dir, 'missing', 'registries.json') });
  assert.throws(() => broken.add(HOST, null), { key: 'admin.notSaved' });
  assert.equal(broken.has(HOST), false);

  await writeFile(file, '{ not json');
  assert.deepEqual(createStore({ file }).list(), []);
});

test('verify logs in with the offered credential only', async () => {
  const seen = [];
  const check = createChecker(fakeRegistry(seen), { auth: NO_AUTH });
  assert.deepEqual(await check.verify(HOST, CRED), { ok: true, login: 'verified' });
  assert.equal((await check.verify(HOST, basicCredential('reader', 'wrong'))).key, 'admin.loginFailed');
  assert.deepEqual(await check.verify(HOST), { ok: true, login: 'needed' });
  assert.ok(seen.every((r) => r.url === `https://${HOST}/v2/`));
  const down = createChecker(async () => { throw Object.assign(new TypeError('x'), { cause: { code: 'SELF_SIGNED_CERT_IN_CHAIN' } }); }, { auth: NO_AUTH });
  assert.equal((await down.verify(HOST)).key, 'reg.tls');
  const unnamed = createChecker(async () => { throw Object.assign(new TypeError('x'), { cause: { code: 'ENOTFOUND' } }); }, { auth: NO_AUTH });
  assert.equal((await unnamed.verify(HOST)).key, 'reg.dns');
  assert.equal((await unnamed('quay.io/team/app:1')).key, 'reg.dns');
});

async function start(t, options) {
  const server = createApp({ auth: NO_AUTH, ...options });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body = {}, headers = { 'x-admin-token': 'admin-token-0123456789' }) => {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { base, post };
}

test('admin API: off by default, token guarded, add and remove while running', async (t) => {
  const store = createStore();
  const checkImage = createChecker(fakeRegistry(), { auth: NO_AUTH, store });
  const off = await start(t, { store, checkImage });
  assert.equal((await off.post('/api/registries')).status, 403);

  const { base, post } = await start(t, { store, checkImage, allowRegistryAdmin: true, adminToken: 'admin-token-0123456789' });
  assert.equal((await (await fetch(`${base}/api/info`)).json()).registryAdmin, true);
  assert.equal((await post('/api/registries', {}, {})).status, 401);
  assert.equal((await post('/api/registries', {}, { 'x-admin-token': 'nope' })).status, 401);
  assert.equal((await post('/api/registries', {}, { 'x-admin-token': 'admin-token-0123456789', Origin: 'http://evil.example' })).status, 403);

  const image = async () => (await (await fetch(`${base}/api/check-image?ref=${HOST}/team/app:1.0`)).json()).status;
  assert.equal(await image(), 'blocked');

  const refused = await post('/api/registries/add', { host: HOST, username: 'reader', password: 'wrong' });
  assert.deepEqual([refused.status, refused.body.key, store.list().length], [422, 'admin.loginFailed', 0]);

  const added = await post('/api/registries/add', { host: HOST, username: 'reader', password: 'test-password' });
  assert.deepEqual([added.status, added.body.result.login, added.body.added], [200, 'verified', [{ host: HOST, username: 'reader' }]]);
  assert.ok(!JSON.stringify(added.body).includes('test-password') && !JSON.stringify(added.body).includes(CRED));
  assert.equal(await image(), 'exists');

  assert.equal((await post('/api/registries/remove', { host: HOST })).status, 200);
  assert.equal(await image(), 'blocked');
  assert.equal((await post('/api/registries/remove', { host: HOST })).status, 404);
  assert.equal((await post('/api/registries/add', { host: 'a/b' })).body.key, 'admin.badHost');
});

test('connection status: addresses, DNS servers, answer and stored login', async (t) => {
  const store = createStore();
  const checkImage = createChecker(fakeRegistry(), { auth: NO_AUTH, store });
  const lookup = async (name) => {
    if (name !== 'registry.local') throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
    return [{ address: '10.0.0.7', family: 4 }, { address: '10.0.0.7', family: 4 }];
  };
  const { post } = await start(t, { store, checkImage, lookup, dnsServers: () => ['10.0.0.53'], allowRegistryAdmin: true, adminToken: 'admin-token-0123456789' });
  assert.equal((await post('/api/registries/lookup', { host: HOST }, {})).status, 401);
  const found = (await post('/api/registries/lookup', { host: HOST })).body;
  assert.deepEqual([found.name, found.addresses, found.servers, found.error, found.registry], ['registry.local', ['10.0.0.7'], ['10.0.0.53'], null, { ok: true, login: 'needed' }]);
  const missing = (await post('/api/registries/lookup', { host: 'regsitry.local:5000' })).body;
  assert.deepEqual([missing.error, missing.addresses, missing.registry], ['ENOTFOUND', [], null]);
  assert.equal(store.list().length, 0);
  store.add(HOST, CRED);
  assert.deepEqual((await post('/api/registries/lookup', { host: HOST })).body.registry, { ok: true, login: 'verified' });
});

test('options from CONTAINEREDITOR_SERVE_ARGS are read one by one', async () => {
  const lines = [];
  const io = { out: () => {}, err: (s) => lines.push(s) };
  // Two options in one variable are two options: the password check of --allow-any-ip is reached.
  assert.equal(await main(['serve'], { ...io, env: { CONTAINEREDITOR_SERVE_ARGS: ' --allow-any-ip   --allow-registry-admin ' } }), 2);
  assert.match(lines.join('\n'), /CONTAINEREDITOR_PASSWORD/);
  lines.length = 0;
  assert.equal(await main(['serve'], { ...io, env: { CONTAINEREDITOR_SERVE_ARGS: '--no-such-option' } }), 2);
  assert.match(lines.join('\n'), /no-such-option/);
  // Other commands ignore it.
  assert.equal(await main(['help'], { ...io, env: { CONTAINEREDITOR_SERVE_ARGS: '--no-such-option' } }), 0);
});

test('serve refuses stray arguments instead of ignoring them', async () => {
  const lines = [];
  const code = await main(['serve', 'set', 'ENV', 'CONTAINEREDITOR_REGISTRIES=a:5000'], { out: () => {}, err: (s) => lines.push(s) });
  assert.equal(code, 2);
  assert.match(lines.join('\n'), /-e CONTAINEREDITOR_REGISTRIES=a:5000/);
  const help = [];
  assert.equal(await main(['help'], { out: (s) => help.push(s), err: () => {} }), 0);
  assert.match(help.join('\n'), /--allow-registry-admin[\s\S]*NODE_EXTRA_CA_CERTS/);
});

test('the help window has all four languages', async () => {
  const { HELP } = await import('../public/help.js');
  for (const section of HELP) {
    for (const text of [section.title, ...section.steps, ...(section.table ?? []).map((row) => row[1])]) {
      assert.equal(text.length, 4);
      assert.ok(text.every(Boolean));
    }
  }
});
