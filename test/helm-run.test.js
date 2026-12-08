import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/server.js';
import { NO_AUTH } from '../server/auth.js';
import { checkFiles, detectHelm, readOutput, runHelm } from '../server/helm.js';

const hasHelm = Boolean(await detectHelm());
const good = [
  { path: 'Chart.yaml', content: 'apiVersion: v2\nname: web\nversion: 0.1.0\n' },
  { path: 'values.yaml', content: 'replicas: 2\n' },
  { path: 'templates/cm.yaml', content: 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: {{ .Release.Name }}\n  namespace: {{ .Release.Namespace }}\ndata:\n  replicas: {{ .Values.replicas | quote }}\n' },
];

test('only the files of a chart are accepted', () => {
  assert.equal(checkFiles(good), good);
  for (const path of ['../x.yaml', '/etc/passwd', 'templates/../../x', 'templates//a.yaml', 'templates/.hidden', '.env', 'Chart.yaml/..', 'templates/a b.yaml', '']) {
    assert.throws(() => checkFiles([{ path, content: '' }]), { key: 'helm.run.badPath' }, path);
  }
  assert.throws(() => checkFiles([]), { key: 'helm.run.files' });
  assert.throws(() => checkFiles([{ path: 'files', content: '' }, { path: 'files/a', content: '' }]), { key: 'helm.run.badPath' });
  assert.throws(() => checkFiles([good[0], good[0]]), { key: 'helm.run.badPath' });
  assert.throws(() => checkFiles([{ path: 'values.yaml', content: 'x'.repeat(1024 * 1024 + 1) }]), { key: 'helm.run.tooBig' });
  assert.throws(() => checkFiles([{ path: 'values.yaml', content: 5 }]), { key: 'helm.run.badPath' });
});

test('Helm output is read into findings with files and lines', () => {
  const lint = readOutput('lint', { stdout: '==> Linting chart\n[INFO] Chart.yaml: icon is recommended\n[ERROR] templates/a.yaml: unable to parse YAML: error converting YAML to JSON: yaml: line 5: did not find expected key\n[WARNING] templates/: directory does not exist\n', stderr: '' });
  assert.deepEqual(lint.map((f) => [f.severity, f.file, f.line]), [['info', 'Chart.yaml', undefined], ['error', 'templates/a.yaml', undefined], ['warning', undefined, undefined]]);
  const template = readOutput('template', { stdout: '', stderr: 'Error: parse error at (chart/templates/a.yaml:3): unexpected EOF\n\nUse --debug' });
  assert.deepEqual(template, [{ severity: 'error', text: 'parse error at (chart/templates/a.yaml:3): unexpected EOF', file: 'templates/a.yaml', line: 3 }]);
  assert.equal(readOutput('template', { stderr: 'Error: execution error at (chart/templates/b.yaml:4:27): boom', stdout: '' })[0].line, 4);
  // an error whose reason is on the next lines
  const nil = readOutput('template', { stdout: '', stderr: 'Error: my-app/templates/d.yaml:7:22\n  executing "x" at <.Values.a.b>:\n    nil pointer evaluating interface {}.b\n\nUse --debug flag to render out invalid YAML' });
  assert.deepEqual([nil[0].file, nil[0].line, /nil pointer evaluating/.test(nil[0].text)], ['templates/d.yaml', 7, true]);
});

test('Helm renders a chart and reports a broken one', { skip: !hasHelm }, async () => {
  const lint = await runHelm(good, 'lint');
  assert.equal(lint.code, 0, lint.stdout + lint.stderr);
  const rendered = await runHelm(good, 'template', { namespace: 'shop', release: 'web' });
  assert.equal(rendered.code, 0, rendered.stderr);
  assert.match(rendered.stdout, /name: web\n\s+namespace: shop/);
  assert.match(rendered.stdout, /replicas: "2"/);
  const broken = [good[0], good[1], { path: 'templates/cm.yaml', content: 'a: {{ if .Values.replicas }}\n' }];
  const failed = await runHelm(broken, 'template');
  assert.notEqual(failed.code, 0);
  const found = readOutput('template', failed);
  assert.equal(found[0].file, 'templates/cm.yaml');
  assert.ok(found[0].line >= 1, 'a line of the file');
  // The temporary folder is gone, and nothing leaks from the machine: no KUBECONFIG, no cluster.
  const probe = await runHelm([...good.slice(0, 2), { path: 'templates/e.yaml', content: 'kubeconfig: {{ (lookup "v1" "Namespace" "" "kube-system") | toJson | quote }}\n' }], 'template');
  assert.match(probe.stdout, /kubeconfig: "\{\}"/);
});

async function start(t, options) {
  const server = createApp({ auth: NO_AUTH, ...options });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = { 'X-Editor-Request': '1' }) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { base, post };
}

test('helm API: off by default, guarded, one run at a time', async (t) => {
  const off = await start(t, {});
  const status = await fetch(`${off.base}/api/helm`);
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { enabled: false });
  assert.equal((await off.post('/api/helm/lint', { files: good })).status, 403);
  assert.ok(!('helm' in (await (await fetch(`${off.base}/api/info`)).json())));

  let release;
  const gate = new Promise((done) => { release = done; });
  const calls = [];
  const on = await start(t, {
    allowHelm: true,
    helmDetect: async () => 'v3.test',
    helmRunner: async (files, action, options) => { calls.push([action, files.length, options]); await gate; return { code: 0, stdout: 'ok', stderr: '', cut: false }; },
  });
  assert.deepEqual(await (await fetch(`${on.base}/api/helm`)).json(), { enabled: true, version: 'v3.test' });
  assert.equal((await (await fetch(`${on.base}/api/info`)).json()).helm, true);
  assert.equal((await on.post('/api/helm/lint', { files: good }, {})).status, 403);
  assert.equal((await on.post('/api/helm/lint', { files: good }, { 'X-Editor-Request': '1', Origin: 'http://evil.example' })).status, 403);
  assert.equal((await on.post('/api/helm/lint', { files: [{ path: '../x', content: '' }] })).status, 400);
  assert.equal(calls.length, 0, 'bad files never reach Helm');

  // While one run is going, a second is refused; then the first finishes.
  const first = on.post('/api/helm/template', { files: good, namespace: 'shop', release: 'web' });
  for (let i = 0; i < 50 && !calls.length; i++) await new Promise((done) => setTimeout(done, 20));
  const second = await on.post('/api/helm/lint', { files: good });
  assert.equal(second.status, 409);
  release();
  const answer = await (await first).json();
  assert.deepEqual([answer.ok, answer.action, answer.output], [true, 'template', 'ok']);
  assert.deepEqual(calls, [['template', 3, { namespace: 'shop', release: 'web' }]]);
  // and the next one runs again
  assert.equal((await on.post('/api/helm/lint', { files: good })).status, 200);
});

test('a values schema may only refer to itself', () => {
  const schema = (content, path = 'values.schema.json') => () => checkFiles([{ path, content }]);
  assert.doesNotThrow(schema('{"$schema":"https://json-schema.org/draft-07/schema#","definitions":{"a":{"type":"string"}},"properties":{"x":{"$ref":"#/definitions/a"},"$ref":{"type":"string"}}}'));
  for (const ref of ['file:///etc/passwd', 'http://10.0.0.1/x.json', 'other.json', '/etc/hosts']) {
    assert.throws(schema(JSON.stringify({ properties: { a: { allOf: [{ $ref: ref }] } } })), { key: 'helm.run.schemaRef' }, ref);
  }
  assert.throws(schema('{"$schema":"file:///etc/passwd"}'), { key: 'helm.run.schemaRef' });
  assert.throws(schema('{"\\u0024ref":"file:///etc/passwd"}'), { key: 'helm.run.schemaRef' });
  assert.throws(schema('{"$ref":"file:///x"}', 'charts/sub/values.schema.json'), { key: 'helm.run.schemaRef' });
  assert.throws(schema('not json'), { key: 'helm.run.schemaJson' });
});

test('a run that takes too long is killed, even when it ignores SIGTERM', { skip: process.platform === 'win32' }, async () => {
  const bin = await mkdtemp(join(tmpdir(), 'ce-fake-helm-'));
  const path = process.env.PATH;
  try {
    await writeFile(join(bin, 'helm'), '#!/bin/sh\ntrap "" TERM\nexec sleep 30\n', { mode: 0o755 });
    process.env.PATH = `${bin}:${path}`;
    const started = Date.now();
    const result = await runHelm([{ path: 'Chart.yaml', content: '' }], 'template', { timeout: 300 });
    assert.equal(result.code, -1);
    assert.match(result.stderr, /too long/);
    assert.ok(Date.now() - started < 5000);
  } finally {
    process.env.PATH = path;
    await rm(bin, { recursive: true, force: true });
  }
});
