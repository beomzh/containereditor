import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isEditorFile, listFiles, readEditorFile, saveEditorFile } from '../server/files.js';
import { createApp } from '../server/server.js';
import { NO_AUTH } from '../server/auth.js';

const folder = () => mkdtemp(join(tmpdir(), 'files-'));

test('only Dockerfile and YAML/JSON names directly in the folder', () => {
  for (const ok of ['Dockerfile', 'Containerfile', 'Dockerfile.prod', 'api.dockerfile', 'app.yaml', 'a.yml', 'x.json', '배포.yaml']) assert.ok(isEditorFile(ok), ok);
  for (const bad of ['', '.env', '.hidden.yaml', '../a.yaml', 'a/b.yaml', 'a\\b.yaml', 'notes.txt', 'id_rsa', 'run.sh', 'Dockerfile/..', 'a.yaml\n', 'x'.repeat(200)]) assert.ok(!isEditorFile(bad), JSON.stringify(bad));
});

test('save, list, read and refuse to replace without asking', async () => {
  const dir = await folder();
  await saveEditorFile(dir, 'app.yaml', 'a: 1\n');
  await assert.rejects(saveEditorFile(dir, 'app.yaml', 'a: 2\n'), { key: 'files.exists' });
  await saveEditorFile(dir, 'app.yaml', 'a: 3\n', { overwrite: true });
  assert.equal(await readEditorFile(dir, 'app.yaml'), 'a: 3\n');
  await writeFile(join(dir, 'secret.txt'), 'x');
  assert.deepEqual((await listFiles(dir)).map((f) => f.name), ['app.yaml']);
  assert.deepEqual((await readdir(dir)).sort(), ['app.yaml', 'secret.txt']); // no temporary files left
  await assert.rejects(readEditorFile(dir, 'secret.txt'), { key: 'files.badName' });
  await assert.rejects(readEditorFile(dir, 'none.yaml'), { key: 'files.missing' });
  await assert.rejects(saveEditorFile(dir, 'big.yaml', 'x'.repeat(600 * 1024)), { key: 'files.tooBig' });
});

test('symbolic links are not followed', { skip: process.platform === 'win32' }, async () => {
  const dir = await folder();
  const outside = join(await folder(), 'outside.yaml');
  await writeFile(outside, 'keep');
  await symlink(outside, join(dir, 'link.yaml'));
  assert.deepEqual(await listFiles(dir), []);
  await assert.rejects(readEditorFile(dir, 'link.yaml'), { key: 'files.notFile' });
  await assert.rejects(saveEditorFile(dir, 'link.yaml', 'changed', { overwrite: true }), { key: 'files.notFile' });
  assert.equal(await readFile(outside, 'utf8'), 'keep');
});

test('files API: off by default; writing needs the custom header and the same origin', async (t) => {
  const dir = await folder();
  const start = async (options) => {
    const server = createApp({ auth: NO_AUTH, workspace: dir, ...options });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const save = async (body, headers = { 'X-Editor-Request': '1' }) => (await fetch(`${base}/api/files/save`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })).status;
    return { base, save };
  };
  const off = await start({});
  assert.deepEqual(await (await fetch(`${off.base}/api/files`)).json(), { enabled: false, files: [] });
  assert.equal(await off.save({ name: 'a.yaml', content: 'a' }), 403);

  const on = await start({ allowFiles: true });
  const body = { name: 'a.yaml', content: 'a: 1\n' };
  assert.equal(await on.save(body, {}), 403);
  assert.equal(await on.save(body, { 'X-Editor-Request': '1', Origin: 'http://evil.example' }), 403);
  assert.equal(await on.save(body), 200);
  assert.equal(await on.save(body), 409);
  assert.equal(await on.save({ ...body, overwrite: true }), 200);
  assert.equal(await on.save({ name: '../a.yaml', content: '' }), 400);
  assert.deepEqual((await (await fetch(`${on.base}/api/files`)).json()).files.map((f) => f.name), ['a.yaml']);
  assert.deepEqual(await (await fetch(`${on.base}/api/files/content?name=a.yaml`)).json(), { content: 'a: 1\n' });
});
