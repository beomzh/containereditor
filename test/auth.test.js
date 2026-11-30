import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAuth, loadAuth, NO_AUTH } from '../server/auth.js';
import { createChecker } from '../server/registry.js';

const LOGIN = Buffer.from('robot:test-password').toString('base64');
const reply = (status, headers = {}, body = {}) => ({ status, ok: status < 300, headers: new Headers(headers), json: async () => body });

test('auth file: keys, path-specific entries and unusable ones', () => {
  const auth = parseAuth(JSON.stringify({ auths: {
    'https://index.docker.io/v1/': { auth: LOGIN },
    'Harbor.example.com': { auth: 'aG9zdA==' },
    'harbor.example.com/team': { username: 'a', password: 'b' },
    'ghcr.io': {},
  } }));
  assert.equal(auth.credential('registry-1.docker.io', 'me/app'), LOGIN);
  assert.equal(auth.credential('harbor.example.com', 'other/app'), 'aG9zdA==');
  assert.equal(auth.credential('harbor.example.com', 'team/app'), Buffer.from('a:b').toString('base64'));
  assert.equal(auth.credential('evil.example.com', 'team/app'), null);
  assert.deepEqual(auth.skipped, ['ghcr.io']);
  assert.equal(loadAuth('/no/such/file'), NO_AUTH);
});

/** A private registry asking for a token or a password; records where credentials were sent. */
function registry({ challenge, tokenHost = 'harbor.example.com' }) {
  const sent = [];
  const fetchImpl = async (input, options = {}) => {
    const url = new URL(input);
    const authorization = options.headers?.Authorization ?? null;
    if (authorization) sent.push([url.host, authorization.split(' ')[0]]);
    if (url.pathname === '/token') return authorization === `Basic ${LOGIN}` ? reply(200, {}, { token: 't' }) : reply(401);
    const ok = challenge === 'Basic' ? authorization === `Basic ${LOGIN}` : authorization === 'Bearer t';
    if (!ok) return reply(401, { 'www-authenticate': challenge === 'Basic' ? 'Basic realm="x"' : `Bearer realm="https://${tokenHost}/token",service="r"` });
    if (url.pathname.endsWith('/tags/list')) return reply(200, {}, { tags: ['1.0'] });
    return reply(200, { 'docker-content-digest': 'sha256:abc' }, {});
  };
  return { fetchImpl, sent };
}
const auth = parseAuth(JSON.stringify({ auths: { 'harbor.example.com': { auth: LOGIN } } }));

test('private images are checked with the login, by token or password', async () => {
  for (const challenge of ['Bearer', 'Basic']) {
    const { fetchImpl, sent } = registry({ challenge });
    const check = createChecker(fetchImpl, { auth });
    assert.equal((await check('harbor.example.com/team/app:1.0')).status, 'exists', challenge);
    assert.deepEqual(await check.listTags('harbor.example.com/team/app', ''), ['1.0']);
    assert.ok(sent.every(([host]) => host === 'harbor.example.com'));
  }
});

test('without a login a private registry is not contacted or not readable', async () => {
  const { fetchImpl, sent } = registry({ challenge: 'Bearer' });
  assert.equal((await createChecker(fetchImpl, { auth: NO_AUTH })('harbor.example.com/team/app:1')).status, 'blocked');
  const wrong = parseAuth(JSON.stringify({ auths: { 'harbor.example.com': { auth: 'd3Jvbmc6d3Jvbmc=' } } }));
  const result = await createChecker(fetchImpl, { auth: wrong })('harbor.example.com/team/app:1');
  assert.deepEqual([result.status, result.key], ['auth_required', 'reg.authFailed']);
  assert.ok(sent.every(([host]) => host === 'harbor.example.com'));
});

test('the password is not sent to another token host', async () => {
  const { fetchImpl, sent } = registry({ challenge: 'Bearer', tokenHost: 'ghcr.io' });
  const result = await createChecker(fetchImpl, { auth })('harbor.example.com/team/app:1');
  assert.equal(result.status, 'auth_required');
  assert.deepEqual(sent, []);
});
