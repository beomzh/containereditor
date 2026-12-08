import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createTar, readTar } from '../public/core/tar.js';
import { chartFromEntries, expandSubcharts } from '../public/core/chart-import.js';

const bytes = (text) => new TextEncoder().encode(text);

test('a tar made here is read back, long paths included', () => {
  const long = `app/templates/${'deep/'.repeat(25)}x.yaml`;
  const files = [{ path: 'app/Chart.yaml', content: 'name: app\n' }, { path: long, content: '한글\n' }];
  const read = readTar(createTar(files));
  assert.deepEqual(read.map((f) => [f.path, new TextDecoder().decode(f.data)]), files.map((f) => [f.path, f.content]));
  assert.throws(() => readTar(new Uint8Array(1024).fill(65)), RangeError);
});

test('the chart is the folder of the top Chart.yaml; what cannot be edited is named', () => {
  const entry = (path, text = 'x\r\n') => ({ path, data: typeof text === 'string' ? bytes(text) : text });
  const chart = chartFromEntries([
    entry('repo/app/Chart.yaml'), entry('repo/app/templates/a.yaml'), entry('repo/app/charts/sub/Chart.yaml'),
    entry('repo/app/files/app.conf'), entry('repo/app/.DS_Store'), entry('repo/app/icon.png', new Uint8Array([137, 80, 0, 1])),
    entry('repo/app/charts/dep-1.0.0.tgz'), entry('repo/app/.env'), entry('repo/other.txt'),
  ]);
  assert.deepEqual(chart.files.map((f) => f.path), ['Chart.yaml', 'templates/a.yaml', 'charts/sub/Chart.yaml', 'files/app.conf']);
  assert.equal(chart.files[0].content, 'x\n');
  assert.deepEqual(chart.skipped, ['charts/dep-1.0.0.tgz', 'icon.png', '.env']);
  assert.equal(chartFromEntries([entry('a/values.yaml')]), null);
});

const helm = spawnSync('helm', ['version', '--short']).status === 0;
test('a chart packaged by helm opens with every file', { skip: !helm }, async () => {
  const base = await mkdtemp(join(tmpdir(), 'ce-import-'));
  try {
    assert.equal(spawnSync('helm', ['create', 'shop'], { cwd: base }).status, 0);
    await mkdir(join(base, 'shop', 'crds'));
    await writeFile(join(base, 'shop', 'crds', 'w.yaml'), 'kind: CustomResourceDefinition\n');
    assert.equal(spawnSync('helm', ['package', 'shop'], { cwd: base }).status, 0);
    const archive = (await readdir(base)).find((f) => f.endsWith('.tgz'));
    const chart = chartFromEntries(readTar(new Uint8Array(gunzipSync(await readFile(join(base, archive))))));
    const paths = chart.files.map((f) => f.path);
    for (const p of ['Chart.yaml', 'values.yaml', '.helmignore', 'crds/w.yaml', 'templates/_helpers.tpl', 'templates/deployment.yaml', 'templates/tests/test-connection.yaml']) assert.ok(paths.includes(p), p);
    assert.deepEqual(chart.skipped, []);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('packed subcharts are unpacked into folders', async () => {
  const gunzip = async (data) => new Uint8Array(gunzipSync(data));
  const pack = (files) => new Uint8Array(gzipSync(createTar(files)));
  const inner = pack([{ path: 'common/Chart.yaml', content: 'name: common\n' }]);
  // A subchart inside a subchart.
  const sub = new Uint8Array(gzipSync(createTar([{ path: 'db/Chart.yaml', content: 'name: db\n' }])));
  const entries = [
    { path: 'app/Chart.yaml', data: bytes('name: app\n') },
    { path: 'app/charts/common-1.0.0.tgz', data: inner },
    { path: 'app/charts/db-2.0.0.tgz', data: sub },
    { path: 'app/charts/broken.tgz', data: bytes('not gzip') },
  ];
  const chart = chartFromEntries(await expandSubcharts(entries, gunzip));
  assert.deepEqual(chart.files.map((f) => f.path), ['Chart.yaml', 'charts/common/Chart.yaml', 'charts/db/Chart.yaml']);
  assert.deepEqual(chart.skipped, ['charts/broken.tgz']);
});

test('with too many files the chart still opens with what it cannot do without', () => {
  const entry = (path) => ({ path, data: bytes('x') });
  const chart = chartFromEntries([...Array.from({ length: 230 }, (_, i) => entry(`c/files/f${i}`)), entry('c/values.yaml'), entry('c/templates/a.yaml'), entry('c/Chart.yaml')]);
  assert.deepEqual(chart.files.slice(0, 3).map((f) => f.path), ['Chart.yaml', 'values.yaml', 'templates/a.yaml']);
  assert.equal(chart.files.length, 200);
  assert.equal(chart.skipped.length, 33);
});
